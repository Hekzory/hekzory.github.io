// Git-based "content last changed" date for a single build entry. Shared by
// vite-plugin-sitemap.js (<lastmod>) and the build's {{modified}} token / the
// meta plugin's article:modified_time, so all three can never disagree.
//
// <lastmod>/dateModified should mark when a page's CONTENT last changed (Google
// only trusts it when verifiably accurate), so we derive it per page from that
// page's *real* inputs rather than a single global "shared sources" bucket. For
// each page we resolve:
//   - its recursive <load> graph (shell -> template -> components -> content):
//     the HTML files that actually compose it, tracked at git file granularity;
//   - the i18n leaf keys it references (scanned from that expanded graph): the
//     monolithic dict is shared, so we walk its history per-key, not per-file;
//   - the meta.json title/description/type it renders: same per-key treatment.
// Whichever changed most recently wins. CSS/JS (<link>/<script> refs) and the
// shared chrome on every page (nav/icons/speculation, and for posts the page
// template itself) are presentation, not page content, so they're kept out of
// the date — CSS/JS by construction, chrome via CHROME_FILES below. Falls back
// to a caller-supplied build time when git can't answer honestly (no repo,
// shallow clone, uncommitted/untracked files).

import { readFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { LOCALES, localeOf } from "./i18n-paths.js";
import { pageKey, pick } from "./meta-resolve.js";
import { postSlug, postLocaleData } from "./post-data.js";
import { expandLoads } from "./vite-plugin-html-inject.js";

const maxBuffer = 64 * 1024 * 1024;
function git(args) {
    return execFileSync("git", args, { encoding: "utf-8", maxBuffer }).trim();
}

// A shallow clone (or no repo) can't give honest history; cache the verdict.
let shallow = null;
function gitUnusable() {
    if (shallow === null) {
        try {
            shallow = git(["rev-parse", "--is-shallow-repository"]) === "true";
        } catch {
            shallow = true;
        }
    }
    return shallow;
}

// Newest committer date (%cI = strict ISO 8601, valid <lastmod> as-is) touching
// a single tracked path. null for untracked/uncommitted files. Cached per path.
const fileDateCache = new Map();
function fileLastMod(file) {
    if (fileDateCache.has(file)) return fileDateCache.get(file);
    let date = null;
    try {
        if (!gitUnusable()) date = git(["log", "-1", "--format=%cI", "--", file]) || null;
    } catch {
        date = null;
    }
    fileDateCache.set(file, date);
    return date;
}

// Chronological content history of a tracked JSON file (newest commit first):
// [{ date, data }]. Each entry is the parsed file as of that commit, so we can
// later ask "when did THIS subtree last change" without re-touching git. Cached
// per file (the i18n dict / meta.json are reused across every page).
const jsonHistoryCache = new Map();
function jsonHistory(file) {
    if (jsonHistoryCache.has(file)) return jsonHistoryCache.get(file);
    let hist = [];
    try {
        if (!gitUnusable()) {
            const log = git(["log", "--format=%cI%x1f%H", "--", file]);
            if (log) {
                for (const line of log.split("\n")) {
                    const sep = line.indexOf("\x1f");
                    if (sep < 0) continue;
                    const date = line.slice(0, sep);
                    const hash = line.slice(sep + 1);
                    let data = null;
                    try {
                        data = JSON.parse(git(["show", `${hash}:${file}`]));
                    } catch {
                        data = null; // absent or unparseable at that commit
                    }
                    hist.push({ date, data });
                }
            }
        }
    } catch {
        hist = [];
    }
    jsonHistoryCache.set(file, hist);
    return hist;
}

const getIn = (obj, dotted) =>
    dotted.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);

// Newest commit date at which the projection of `keyPaths` (a slice of a JSON
// file) actually changed value. Walks newest -> oldest and returns the first
// commit whose projection differs from the next-older one, i.e. the most recent
// commit that touched *these* keys (ignoring unrelated edits to the same file).
function jsonSubtreeLastMod(file, keyPaths, defaults = {}) {
    const keys = [...new Set(keyPaths)].filter(Boolean).sort();
    if (keys.length === 0) return null;
    const hist = jsonHistory(file);
    if (hist.length === 0) return null;
    const project = (data) => JSON.stringify(keys.map((k) => getIn(data, k) ?? defaults[k] ?? null));
    for (let i = 0; i < hist.length; i++) {
        const cur = project(hist[i].data);
        const older = i + 1 < hist.length ? project(hist[i + 1].data) : null;
        if (cur !== older) return hist[i].date;
    }
    return hist[hist.length - 1].date;
}

// The index and the article consume different parts of a record. Compare
// resolved values, so changing a fallback matters only where it was used.
function postViews(record, locale) {
    if (!record?.[locale]) return {};
    const { title, excerpt, description, datePublished, section, tags } = postLocaleData(record, locale);
    const img = record.image;
    const image = img?.src && [img.src, img.width, img.height, img.type, pick(img.alt, locale), pick(img.caption, locale)];
    // Adding or removing a translation also changes the remaining page's alternates.
    const languages = LOCALES.filter((lang) => record[lang]);
    return {
        card: JSON.stringify([title, datePublished, excerpt]),
        article: JSON.stringify([title, datePublished, description, section, tags, image, languages]),
    };
}

// Walk the published branch once. Raw diffs give us both blob IDs even for
// removals. A rename changes a card URL, so treat it as a removal + addition.
// First-parent diffs include the net changes introduced by a merge.
function readPostDates() {
    const dates = new Map();
    const changes = [];
    const blobs = new Map();
    const log = git(["log", "--first-parent", "--no-renames", "--raw", "--no-abbrev", "--format=%cI",
        "--", ":(glob)articles/*.post.json"]);
    let date;
    for (const line of log.split("\n")) {
        if (!line) continue;
        if (!line.startsWith(":")) {
            date = line;
            continue;
        }
        const match = line.match(/^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) \w\tarticles\/([a-z0-9-]+)\.post\.json$/);
        if (!match) continue;
        const [, before, after, slug] = match;
        changes.push({ date, slug, before, after });
        for (const id of [before, after]) if (!/^0+$/.test(id)) blobs.set(id, null);
    }
    if (!blobs.size) return dates;

    // --batch frames each object as "<id> blob <bytes>\n<body>\n".
    // Slice bytes before decoding: localized text is not single-byte.
    const data = execFileSync("git", ["cat-file", "--batch"], {
        input: [...blobs.keys()].join("\n") + "\n",
        maxBuffer,
    });
    let pos = 0;
    for (const id of blobs.keys()) {
        const end = data.indexOf(10, pos);
        const [hash, type, length] = data.toString("ascii", pos, end).split(" ");
        const size = Number(length);
        if (hash !== id || type !== "blob" || !Number.isSafeInteger(size) || end + size + 1 >= data.length) {
            throw new Error(`Invalid git cat-file response for ${id}`);
        }
        pos = end + 1;
        try {
            blobs.set(id, JSON.parse(data.toString("utf8", pos, pos + size)));
        } catch { /* No usable post at that revision. */ }
        pos += size + 1;
    }

    // The first differing projection is the newest meaningful edit.
    for (const { date, slug, before, after } of changes) {
        for (const locale of LOCALES) {
            const a = postViews(blobs.get(before), locale);
            const b = postViews(blobs.get(after), locale);
            const page = locale + "/" + slug;
            if (a.card !== b.card && !dates.has(locale)) dates.set(locale, date);
            if (a.article !== b.article && !dates.has(page)) dates.set(page, date);
        }
    }
    return dates;
}

let postDates;
function postLastMod(locale, slug, buildTime) {
    if (gitUnusable()) return buildTime;
    if (postDates === undefined) {
        try {
            postDates = readPostDates();
        } catch (error) {
            console.warn(`[lastmod] Cannot read post history: ${error.message}`);
            postDates = null;
        }
    }
    return postDates ? postDates.get(slug ? locale + "/" + slug : locale) : buildTime;
}

// The i18n-fanout's {{t.dotted.key}} tokens.
const T_RE = /\{\{t\.([\w.]+)\}\}/g;

// Resolve an entry's recursive <load> graph: the set of HTML source files it
// composes from, plus the i18n leaf keys each of those files references. The
// walk is the build's own expandLoads(), so every file is read with its {=$key}
// params already substituted: an article template's src="{=$content}.html" load
// (the prose) enters the graph, and per-post keys like art.posts.<slug>.title
// are tracked concretely. Keys are recorded per file so chrome's keys can be
// dropped with it.
function resolveGraph(root, entryRel) {
    const keysByFile = new Map();
    const collect = (file, html) => {
        const own = keysByFile.get(file) ?? new Set();
        for (const [, key] of html.matchAll(T_RE)) own.add(key);
        keysByFile.set(file, own);
    };
    const entry = entryRel.replace(/\\/g, "/");
    const html = readFileSync(path.resolve(root, entry), "utf-8");
    collect(entry, html);
    expandLoads(root, html, collect);
    return { files: [...keysByFile.keys()], keysByFile };
}

// Post titles, descriptions and og:type never use the profile defaults.
function metaPaths(entryRel, locale, meta, isPost) {
    const pageName = pageKey(entryRel);
    const ov = pageName ? meta?.pages?.[pageName] : null;
    const paths = [`locales.${locale}.siteName`];
    if (!meta?.locales?.[locale]?.siteName) paths.push("siteName");
    if (pageName) paths.push(`pages.${pageName}.robots`);
    if (!isPost) {
        paths.push(ov?.title != null ? `pages.${pageName}.title` : `title.${locale}`);
        paths.push(ov?.description != null ? `pages.${pageName}.description` : `description.${locale}`);
        if (pageName) paths.push(`pages.${pageName}.type`);
    }
    return paths;
}

// Shared site furniture that sits in every page's <load> graph (nav bar, icon
// defs, speculation rules). Like CSS/JS, it's chrome, not page content, so a
// tweak to it must not re-date every page's "content last changed": neither
// its file mtime nor the i18n keys it references (a nav label rename is not a
// content change either) count towards the date.
const CHROME_FILES = new Set([
    "components/waybar.html",
    "components/icons_common.html",
    "components/speculation.html",
]);

// Newest of a page's real inputs (composed HTML files + referenced i18n keys +
// rendered meta keys), or `buildTime` when git can't answer honestly.
export function pageLastMod(root, entryRel, { meta = {}, i18nDir = "i18n", buildTime } = {}) {
    entryRel = entryRel.replace(/\\/g, "/");
    const locale = localeOf(entryRel);
    const { files, keysByFile } = resolveGraph(root, entryRel);
    const slug = postSlug(entryRel);
    const isIndex = /^(?:ru\/)?articles\/index\.html$/.test(entryRel);
    const blog = isIndex || !!slug;
    // The blog shells and templates provide presentation. Keep the index's
    // localized headings and intro, and the post's actual prose dependencies.
    const sources = files.filter((f) => !CHROME_FILES.has(f));
    const contentFiles = blog ? sources.filter((f) => f !== entryRel && !f.startsWith("templates/")) : sources;
    const keys = (isIndex ? sources : contentFiles).flatMap((f) => [...keysByFile.get(f)]);
    if (blog) keys.push("person.name", "art.crumb_home", "art.title");
    // Schema translations used to be visible to the HTML token scanner.
    // Keep these dependencies when JSON-LD is assembled from objects.
    const profile = /^(?:ru\/)?(index|resume)\.html$/.exec(entryRel);
    if (profile) {
        keys.push("person", "home.role", "schema.site_desc", "schema.person_desc",
            "resume.edu.school", "resume.edu.degree", "resume.edu.honors");
        if (profile[1] === "resume") keys.push("schema.page_resume", "art.crumb_home", "resume.crumb");
        else keys.push("schema.page_home");
    }
    // Before the author name was localized, blog JSON-LD used the site's
    // English name. Moving that same name to a dictionary didn't change it.
    const defaults = blog ? { "person.name": meta.siteName } : {};
    const candidates = [
        ...contentFiles.map(fileLastMod),
        profile ? fileLastMod("json-ld.js") : null,
        profile ? jsonSubtreeLastMod("meta.json", ["authorEmail"]) : null,
        blog ? postLastMod(locale, slug, buildTime) : null,
        jsonSubtreeLastMod(path.posix.join(i18nDir, `${locale}.json`), keys, defaults),
        jsonSubtreeLastMod("meta.json", metaPaths(entryRel, locale, meta, !!slug)),
    ].filter(Boolean);
    if (candidates.length === 0) return buildTime;
    return candidates.reduce((a, b) =>
        new Date(a).getTime() >= new Date(b).getTime() ? a : b
    );
}
