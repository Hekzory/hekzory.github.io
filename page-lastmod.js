// Git-based "content last changed" date for a single build entry. Shared by
// the sitemap, Atom feeds, JSON-LD and article:modified_time.
//
// <lastmod>/dateModified should mark when a page's CONTENT last changed (Google
// only trusts it when verifiably accurate), so we derive it per page from that
// page's *real* inputs rather than a single global "shared sources" bucket. For
// each page we resolve:
//   - its recursive <load> graph (shell -> template -> components -> content):
//     the HTML files that actually compose it, tracked at git file granularity;
//   - the i18n leaf keys it references (scanned from that expanded graph): the
//     monolithic dict is shared, so we walk its history per-key, not per-file;
//   - rendered fields in meta.json and profile-data.json: same per-key treatment.
// Whichever changed most recently wins. CSS/JS (<link>/<script> refs) and the
// shared chrome on every page (nav/icons/speculation, and for posts the page
// template itself) are presentation, not page content, so they're kept out of
// the date — CSS/JS by construction, chrome via CHROME_FILES below. Falls back
// to a caller-supplied build time when git can't answer honestly (no repo,
// shallow clone or no usable history).

import { readFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { LOCALES, localeOf } from "./i18n-paths.js";
import { pageKey, pick } from "./meta-resolve.js";
import { postSlug, postLocaleData, postFigureData } from "./post-data.js";
import { resumeContacts } from "./profile-data.js";
import { expandLoads } from "./vite-plugin-html-inject.js";

const maxBuffer = 64 * 1024 * 1024;
function git(root, args) {
    return execFileSync("git", args, { cwd: root, encoding: "utf-8", maxBuffer }).trim();
}

// Cache both derived page dates and their Git inputs for one build only.
// Vite fires buildStart again on every watch rebuild. During dev the server
// keeps the same site object across edits, so never attach a cache there.
function createCache(root) {
    let shallow;
    try {
        shallow = git(root, ["rev-parse", "--is-shallow-repository"]) === "true";
    } catch {
        shallow = true;
    }
    return { root, shallow, pages: new Map(), files: new Map(), histories: new Map() };
}

export function lastmodCachePlugin(site) {
    return {
        name: "lastmod-cache",
        apply: "build",
        buildStart() {
            site.lastmodCache = createCache(site.root);
        },
    };
}

// Newest committer date (%cI = strict ISO 8601, valid <lastmod> as-is).
function fileLastMod(cache, file) {
    if (cache.files.has(file)) return cache.files.get(file);
    let date = null;
    try {
        date = git(cache.root, ["log", "-1", "--format=%cI", "--", file]) || null;
    } catch { /* No usable history. */ }
    cache.files.set(file, date);
    return date;
}

// --batch accepts both raw object IDs (posts) and commit:path (dictionaries
// and metadata). Each reply is "<id> blob <bytes>\n<body>\n" or one line
// "<ref> missing" for a deletion. Find byte boundaries before decoding UTF-8.
function readJsonBlobs(root, refs) {
    const values = new Map();
    if (!refs.length) return values;
    const data = execFileSync("git", ["cat-file", "--batch"], {
        cwd: root, input: refs.join("\n") + "\n", maxBuffer,
    });
    let pos = 0;
    for (const ref of refs) {
        const end = data.indexOf(10, pos);
        if (end < 0) throw new Error(`Missing git cat-file header for ${ref}`);
        const header = data.toString("utf8", pos, end);
        pos = end + 1;
        const byPath = ref.includes(":");
        if (byPath && header === `${ref} missing`) {
            values.set(ref, null);
            continue;
        }
        const [hash, type, length] = header.split(" ");
        const size = Number(length);
        if ((!byPath && (hash !== ref || type !== "blob")) ||
            !Number.isSafeInteger(size) || size < 0 || data[pos + size] !== 10) {
            throw new Error(`Invalid git cat-file response for ${ref}`);
        }
        let value = null;
        if (type === "blob") {
            try {
                const text = data.toString("utf8", pos, pos + size);
                value = JSON.parse(byPath ? text.trim() : text);
            } catch { /* Invalid JSON at this revision. Keep its place in history. */ }
        }
        values.set(ref, value);
        pos += size + 1;
    }
    return values;
}

// Keep git log's ordering and merge semantics, but read all versions of the
// same file with one process instead of launching git show per revision.
function jsonHistory(cache, file) {
    if (cache.histories.has(file)) return cache.histories.get(file);
    let hist = [];
    try {
        const log = git(cache.root, ["log", "--format=%cI%x1f%H", "--", file]);
        const revisions = log.split("\n").filter(Boolean).map((line) => {
            const [date, hash] = line.split("\x1f");
            return { date, ref: `${hash}:${file}` };
        });
        const values = readJsonBlobs(cache.root, revisions.map(({ ref }) => ref));
        hist = revisions.map(({ date, ref }) => ({ date, data: values.get(ref) }));
    } catch (error) {
        console.warn(`[lastmod] Cannot read ${file} history: ${error.message}`);
    }
    cache.histories.set(file, hist);
    return hist;
}

const getIn = (obj, dotted) =>
    dotted.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);

// Newest commit date at which the projection of `keyPaths` (a slice of a JSON
// file) actually changed value. Walks newest -> oldest and returns the first
// commit whose projection differs from the next-older one, i.e. the most recent
// commit that touched *these* keys (ignoring unrelated edits to the same file).
function jsonSubtreeLastMod(cache, file, keyPaths, defaults = {}) {
    const keys = [...new Set(keyPaths)].filter(Boolean).sort();
    if (keys.length === 0) return null;
    return lastChange(jsonHistory(cache, file), (data) =>
        JSON.stringify(keys.map((k) => getIn(data, k) ?? defaults[k] ?? null))
    );
}

function lastChange(hist, project) {
    for (let i = 0; i < hist.length; i++) {
        const cur = project(hist[i].data);
        const older = i + 1 < hist.length ? project(hist[i + 1].data) : null;
        if (cur !== older) return hist[i].date;
    }
    return hist.at(-1)?.date ?? null;
}

function profileLastMod(cache, resume) {
    // All profile URLs appear in sameAs. Home-only addresses and usernames
    // don't change the resume, even though both pages read the same file.
    return lastChange(jsonHistory(cache, "profile-data.json"), (data) => {
        if (!data) return null;
        const contacts = Object.entries(data.contacts || {}).map(([key, contact]) =>
            (resume ? resumeContacts.includes(key) : contact?.icon) ? contact : contact?.url
        ).filter(Boolean);
        return JSON.stringify([contacts, data.skills]);
    });
}

// The index and the article consume different parts of a record. Compare
// resolved values, so changing a fallback matters only where it was used.
function postViews(record, locale) {
    if (!record?.[locale]) return {};
    const { title, excerpt, description, datePublished, section, tags } = postLocaleData(record, locale);
    const img = record.image;
    const image = img?.src && [img.src, img.width, img.height, img.type, pick(img.alt, locale)];
    const figure = postFigureData(record, locale);
    // Adding or removing a translation also changes the remaining page's alternates.
    const languages = LOCALES.filter((lang) => record[lang]);
    return {
        card: JSON.stringify([title, datePublished, excerpt]),
        article: JSON.stringify([title, datePublished, description, section, tags, image, figure, languages]),
    };
}

// Walk the published branch once. Raw diffs give us both blob IDs even for
// removals. A rename changes a card URL, so treat it as a removal + addition.
// First-parent diffs include the net changes introduced by a merge.
function readPostDates(root) {
    const dates = new Map();
    const changes = [];
    const ids = new Set();
    const log = git(root, ["log", "--first-parent", "--no-renames", "--raw", "--no-abbrev", "--format=%cI",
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
        for (const id of [before, after]) if (!/^0+$/.test(id)) ids.add(id);
    }
    const blobs = readJsonBlobs(root, [...ids]);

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

function postLastMod(cache, locale, slug, buildTime) {
    if (cache.postDates === undefined) {
        try {
            cache.postDates = readPostDates(cache.root);
        } catch (error) {
            console.warn(`[lastmod] Cannot read post history: ${error.message}`);
            cache.postDates = null;
        }
    }
    return cache.postDates ? cache.postDates.get(slug ? locale + "/" + slug : locale) : buildTime;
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
    "components/head-common.html",
    "components/profile-image.html",
    "components/waybar.html",
    "components/icons_common.html",
    "components/speculation.html",
]);

// Newest of a page's real inputs (composed HTML files + referenced i18n keys +
// rendered meta keys), or `buildTime` when git can't answer honestly.
export function pageLastMod(root, entryRel, site = {}) {
    entryRel = entryRel.replace(/\\/g, "/");
    const cache = site.lastmodCache ?? createCache(root);
    if (cache.shallow) return site.buildTime;
    if (!cache.pages.has(entryRel)) cache.pages.set(entryRel, computeLastMod(cache, entryRel, site));
    return cache.pages.get(entryRel);
}

function computeLastMod(cache, entryRel, { meta = {}, i18nDir = "i18n", buildTime }) {
    const locale = localeOf(entryRel);
    const { files, keysByFile } = resolveGraph(cache.root, entryRel);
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
            "resume.edu.school", "resume.edu.degree", "resume.edu.honors", "ui.copy_email");
        if (profile[1] === "resume") keys.push("schema.page_resume", "art.crumb_home", "resume.crumb", "resume.cat");
        else keys.push("schema.page_home", "ui.copy_discord", "ui.copy_yandex");
    }
    // Before the author name was localized, blog JSON-LD used the site's
    // English name. Moving that same name to a dictionary didn't change it.
    const defaults = blog ? { "person.name": meta.siteName } : {};
    const candidates = [
        ...contentFiles.map((file) => fileLastMod(cache, file)),
        profile ? fileLastMod(cache, "json-ld.js") : null,
        profile ? jsonSubtreeLastMod(cache, "meta.json", ["authorEmail"]) : null,
        profile ? profileLastMod(cache, profile[1] === "resume") : null,
        blog ? postLastMod(cache, locale, slug, buildTime) : null,
        jsonSubtreeLastMod(cache, path.posix.join(i18nDir, `${locale}.json`), keys, defaults),
        jsonSubtreeLastMod(cache, "meta.json", metaPaths(entryRel, locale, meta, !!slug)),
    ].filter(Boolean);
    if (candidates.length === 0) return buildTime;
    return candidates.reduce((a, b) =>
        new Date(a).getTime() >= new Date(b).getTime() ? a : b
    );
}
