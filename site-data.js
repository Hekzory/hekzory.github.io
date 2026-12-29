import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { LOCALES, PAGE_DIRS } from "./i18n-paths.js";
import { generateShells, loadPosts } from "./post-data.js";

// One snapshot per Vite configuration. HTML, metadata, feeds and the sitemap
// all see the same inputs and the same fallback timestamp in a shallow clone.
export function loadSiteData(root) {
    const read = (file) => JSON.parse(readFileSync(path.join(root, file), "utf8"));
    const meta = read("meta.json");
    const profile = read("profile-data.json");
    const dictionaries = Object.fromEntries(LOCALES.map((locale) => [locale, read(`i18n/${locale}.json`)]));
    const posts = loadPosts(root);
    const shells = [...generateShells(root, posts)];

    // Only the generated article routes and their indexes are public.
    const pages = new Set(PAGE_DIRS.flatMap((dir) => {
        if (dir === "articles" || dir === "ru/articles") {
            return [`${dir}/index.html`, ...shells.filter((rel) => rel.startsWith(dir + "/"))];
        }
        return readdirSync(path.join(root, dir))
            .filter((name) => name.endsWith(".html"))
            .map((name) => dir ? `${dir}/${name}` : name);
    }));
    const buildTime = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    return { root, meta, profile, dictionaries, posts, pages, buildTime };
}

// The dev server keeps its plugins between requests. Replace the snapshot
// only after all inputs and route conflicts have been checked.
export function refreshSiteData(site, file) {
    const rel = path.relative(site.root, file).replaceAll("\\", "/");
    if (rel !== "meta.json" && rel !== "profile-data.json" && !/^i18n\/[^/]+\.json$/.test(rel) &&
        !/^articles\/[^/]+\.post\.json$/.test(rel) &&
        !/^(?:ru\/)?articles\/content\/[^/]+\.html$/.test(rel)) return false;
    Object.assign(site, loadSiteData(site.root));
    return true;
}
