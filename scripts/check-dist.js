// Post-build sanity check for dist/, runs in CI before the
// Pages deploy and locally via `pnpm run check`.
//
// What it verifies, per built page:
//   - <html lang>, <title>, <link rel="canonical"> are present;
//   - the View Transition rule matches its CSP hash and the render target exists;
//   - each article header and title has a unique transition partner in its list;
//   - every <script type="application/ld+json"> and type="speculationrules"
//     block is valid JSON (a broken one silently disables structured data);
//   - every same-site href/src, including relative URLs and fragments, resolves
//     to a file in dist/, using GitHub Pages' clean-URL rules — so a typo'd
//     link, a missing hreflang twin or a renamed asset fails the build;
//   - every <use href="#id"> points at an id on the same page (the icon
//     sprites are pruned per page at build time).
// Plus: every sitemap <loc>/<xhtml:link>, and every feed <link href>/<id>,
// resolves the same way. And every letter/digit/mark in the visible text of
// every page is in the subset web font (see assets-src/README.md): a missing
// one wouldn't break the page, it would quietly render in the fallback face.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import path from "node:path";
import { localeOf } from "../i18n-paths.js";
import { postSlug } from "../post-data.js";
import { checkPageLinks, linkChecker, pageIds } from "./check-links.js";
import { checkXml } from "./check-xml.js";

const DIST = path.resolve(process.argv[2] || "dist");
const problems = [];

function walk(dir, out = []) {
    for (const f of readdirSync(dir)) {
        const p = path.join(dir, f);
        if (statSync(p).isDirectory()) walk(p, out);
        else out.push(p);
    }
    return out;
}

// Codepoints a WOFF2 font maps to a real glyph, read straight from its cmap.
// WOFF2 is one brotli stream of all tables in directory order; cmap is never
// transformed, so only the directory has to be walked to find its slice.
function woff2Codepoints(file) {
    const buf = readFileSync(file);
    if (buf.toString("latin1", 0, 4) !== "wOF2") throw new Error("not a WOFF2 file");
    const numTables = buf.readUInt16BE(12);
    const compressedSize = buf.readUInt32BE(20);
    let pos = 48;
    const base128 = () => {
        let v = 0;
        for (let i = 0; i < 5; i++) {
            const b = buf[pos++];
            v = v * 128 + (b & 0x7f);
            if (!(b & 0x80)) return v;
        }
        throw new Error("bad UIntBase128");
    };
    const tables = [];
    for (let i = 0; i < numTables; i++) {
        const flags = buf[pos++];
        const tagIndex = flags & 0x3f;
        const version = flags >> 6;
        let tag = null;
        if (tagIndex === 63) {
            tag = buf.toString("latin1", pos, pos + 4);
            pos += 4;
        }
        const origLength = base128();
        // glyf (10) / loca (11): version 0 is the transformed form; every other
        // table is transformed only for a non-zero version.
        const transformed = tagIndex === 10 || tagIndex === 11 ? version === 0 : version !== 0;
        const length = transformed ? base128() : origLength;
        tables.push({ isCmap: tagIndex === 0 || tag === "cmap", length });
    }
    const data = brotliDecompressSync(buf.subarray(pos, pos + compressedSize));
    let off = 0;
    let cmap = null;
    for (const t of tables) {
        if (t.isCmap) cmap = data.subarray(off, off + t.length);
        off += t.length;
    }
    if (!cmap) throw new Error("no cmap table");

    const out = new Set();
    const subtables = [];
    for (let i = 0, n = cmap.readUInt16BE(2); i < n; i++) {
        const rec = 4 + i * 8;
        const platform = cmap.readUInt16BE(rec);
        const encoding = cmap.readUInt16BE(rec + 2);
        if (platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))) {
            subtables.push(cmap.readUInt32BE(rec + 4));
        }
    }
    for (const at of subtables) {
        const format = cmap.readUInt16BE(at);
        if (format === 4) {
            const segs = cmap.readUInt16BE(at + 6) / 2;
            const ends = at + 14;
            const starts = ends + segs * 2 + 2;
            const deltas = starts + segs * 2;
            const rangeOffsets = deltas + segs * 2;
            for (let s = 0; s < segs; s++) {
                const end = cmap.readUInt16BE(ends + s * 2);
                const start = cmap.readUInt16BE(starts + s * 2);
                const delta = cmap.readInt16BE(deltas + s * 2);
                const ro = cmap.readUInt16BE(rangeOffsets + s * 2);
                for (let c = start; c <= end && c !== 0xffff; c++) {
                    let gid;
                    if (ro === 0) gid = (c + delta) & 0xffff;
                    else {
                        const g = cmap.readUInt16BE(rangeOffsets + s * 2 + ro + (c - start) * 2);
                        gid = g === 0 ? 0 : (g + delta) & 0xffff;
                    }
                    if (gid) out.add(c);
                }
            }
        } else if (format === 12) {
            for (let g = 0, n = cmap.readUInt32BE(at + 12); g < n; g++) {
                const grp = at + 16 + g * 12;
                const start = cmap.readUInt32BE(grp);
                const end = cmap.readUInt32BE(grp + 4);
                const startGlyph = cmap.readUInt32BE(grp + 8);
                for (let c = start; c <= end; c++) if (startGlyph + (c - start)) out.add(c);
            }
        }
    }
    return out;
}

// The text a page actually renders in its body font: the document minus
// <title>, scripts, styles and inline SVG, tags stripped, entities decoded.
// (<title> and attributes like alt/aria-label are drawn by the browser UI, not
// the page.) Not split on <body>: its start tag is optional and the minifier
// may drop it, which would silently skip this check.
function visibleText(html) {
    return html
        .replace(/<(title|script|style|svg)\b[\s\S]*?<\/\1>/g, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
        .replace(/&(nbsp|amp|lt|gt|quot|apos);/g, (_, e) => ({ nbsp: "\u00a0", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[e]);
}

const files = walk(DIST);

const fontFile = files.find((f) => /[\\/]martianmono-[\w-]+\.woff2$/.test(f));
let fontCmap = null;
if (!fontFile) problems.push("web font assets/martianmono-*.woff2 not found in dist/");
else {
    try {
        fontCmap = woff2Codepoints(fontFile);
    } catch (e) {
        problems.push(`${path.relative(DIST, fontFile)}: can't read cmap (${e.message})`);
    }
}
// Symbols outside the subset (box drawing, ▶, emoji) are expected to fall back;
// they're listed once at the end rather than failing the check.
const fallbackSymbols = new Set();

const built = new Set(files.map((file) => path.relative(DIST, file).split(path.sep).join("/")));
const pages = [...built].filter((rel) => rel.endsWith(".html"));
const documents = new Map(pages.map((rel) => [rel, readFileSync(path.join(DIST, rel), "utf8")]));
const ids = new Map(pages.map((rel) => [rel, pageIds(documents.get(rel), rel, problems)]));
const transitions = new Map();
for (const [rel, html] of documents) {
    const names = new Map();
    for (const [, tag, name] of html.matchAll(/<(\w+)\b[^>]*\sdata-vt="([^"]+)"[^>]*>/g)) {
        if (names.has(name)) problems.push(`${rel}: duplicate view-transition-name "${name}"`);
        names.set(name, tag);
    }
    transitions.set(rel, names);
}
const checkUrl = linkChecker(built, ids, problems);
for (const [rel, html] of documents) {
    checkPageLinks(html, rel, documents, checkUrl, problems);
    if (!/<html[^>]*\slang="[a-z]{2}"/.test(html)) problems.push(`${rel}: missing <html lang>`);
    if (!/<title>[^<]+<\/title>/.test(html)) problems.push(`${rel}: missing <title>`);

    const transitionStyle = html.match(/<style>(@view-transition[^<]+)<\/style>/)?.[1];
    if (!transitionStyle) {
        problems.push(`${rel}: missing inline View Transition rule`);
    } else {
        const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1];
        const hash = createHash("sha256").update(transitionStyle).digest("base64");
        if (!csp?.includes(`'sha256-${hash}'`)) problems.push(`${rel}: View Transition rule does not match its CSP hash`);
    }

    for (const m of html.matchAll(/<script type="(application\/ld\+json|speculationrules)">([\s\S]*?)<\/script>/g)) {
        try {
            JSON.parse(m[2]);
        } catch (e) {
            problems.push(`${rel}: invalid ${m[1]} JSON (${e.message})`);
        }
    }

    if (fontCmap) {
        const missing = new Set();
        for (const ch of visibleText(html)) {
            if (fontCmap.has(ch.codePointAt(0)) || /\s/u.test(ch)) continue;
            if (/[\p{L}\p{M}\p{N}]/u.test(ch)) missing.add(ch);
            else fallbackSymbols.add(ch);
        }
        if (missing.size) {
            const list = [...missing].map((c) => `${c} U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
            problems.push(`${rel}: letter(s) not in the web font subset (add them, see assets-src/README.md): ${list.join(", ")}`);
        }
    }

    const renderTarget = html.match(/<link rel="expect" blocking="render" href="#([^"]+)">/)?.[1];
    if (!ids.get(rel).has(renderTarget)) problems.push(`${rel}: missing render-blocking link or its target`);

    const slug = postSlug(rel);
    if (slug) {
        const list = transitions.get(path.posix.join(path.posix.dirname(rel), "index.html"));
        for (const [prefix, from, to] of [["card", "li", "header"], ["title", "h2", "h1"]]) {
            const name = `${prefix}-${localeOf(rel)}-${slug}`;
            if (list?.get(name) !== from || transitions.get(rel).get(name) !== to) {
                problems.push(`${rel}: missing ${from} ↔ ${to} transition pair "${name}"`);
            }
        }
    }
}

const manifest = "site.webmanifest";
try {
    const { icons } = JSON.parse(readFileSync(path.join(DIST, manifest), "utf8"));
    if (!Array.isArray(icons) || !icons.length) throw new Error("expected an icons array");
    for (const icon of icons) {
        if (!icon.src) throw new Error("missing icon source");
        checkUrl(icon.src, manifest, true);
    }
} catch (e) {
    problems.push(`${manifest}: ${e.message}`);
}

for (const rel of ["sitemap.xml", "feed.xml", "ru/feed.xml"]) {
    try {
        checkXml(rel, readFileSync(path.join(DIST, rel), "utf8"), pages, checkUrl);
    } catch (e) {
        problems.push(`${rel}: ${e.message}`);
    }
}

if (problems.length) {
    console.error(`check-dist: ${problems.length} problem(s)\n  ` + problems.join("\n  "));
    process.exit(1);
}
console.log(`check-dist: ${files.length} files OK`);
if (fallbackSymbols.size) {
    console.log(`check-dist: note: symbols drawn by the fallback font (not in the subset): ${[...fallbackSymbols].join(" ")}`);
}
