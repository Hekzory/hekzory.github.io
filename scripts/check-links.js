import { SITE_ORIGIN, abs, cleanUrl, logicalToFile, siblingFiles } from "../i18n-paths.js";

// Index targets before following any links, including links to later pages.
// Vite emits double-quoted attributes on the final HTML (also for SVG use).
export function pageIds(html, rel, problems) {
    const ids = new Set();
    for (const [, id] of html.matchAll(/\sid="([^"]+)"/g)) {
        if (ids.has(id)) problems.push(`${rel}: duplicate id "${id}"`);
        ids.add(id);
    }
    return ids;
}

// Resolve against the published URL. For example, "a" in /articles/ is
// /articles/a, whereas "a" in /resume is /a. Use only the known output files.
export function linkChecker(files, ids, problems) {
    return function checkUrl(raw, rel, local = false) {
        const label = `${rel}: link "${raw}"`;
        try {
            const url = new URL(raw, abs(cleanUrl(rel)));
            if (url.origin !== SITE_ORIGIN) {
                if (local) problems.push(`${label} must be on ${SITE_ORIGIN}`);
                return;
            }
            const pathname = decodeURIComponent(url.pathname);
            const literal = pathname.slice(1);
            const target = files.has(literal) || pathname.split("/").at(-1).includes(".") ? literal : logicalToFile(pathname);
            if (!files.has(target)) {
                problems.push(`${label} -> missing ${target}`);
            } else if (url.hash && ids.has(target) && !ids.get(target).has(decodeURIComponent(url.hash.slice(1)))) {
                problems.push(`${label} -> missing fragment in ${target}`);
            }
        } catch {
            problems.push(`${label} is invalid`);
        }
    };
}

export function checkAlternates(rel, pairs, pages) {
    const problems = [];
    const expected = new Map();
    if (!/(^|\/)404\.html$/.test(rel)) {
        for (const [lang, file] of Object.entries(siblingFiles(rel))) {
            if (pages.has(file)) expected.set(lang, abs(cleanUrl(file)));
        }
        expected.set("x-default", expected.get("en") ?? expected.get("ru"));
    }
    for (const [lang, href] of pairs) {
        if (!expected.has(lang) || expected.get(lang) !== href) {
            problems.push(`${rel}: unexpected hreflang="${lang}" href="${href}"`);
        }
        expected.delete(lang);
    }
    for (const lang of expected.keys()) problems.push(`${rel}: missing hreflang="${lang}"`);
    return problems;
}

export function checkPageLinks(html, rel, pages, checkUrl, problems) {
    const canonical = [];
    const pairs = [];
    const meta = new Map();
    for (const [, tag, attrs] of html.matchAll(/<(link|meta)\b([^>]*)>/g)) {
        const attr = Object.fromEntries(Array.from(attrs.matchAll(/\s([\w-]+)="([^"]*)"/g),
            ([, name, value]) => [name, value]));
        if (tag === "link" && attr.rel === "canonical") canonical.push(attr.href);
        if (tag === "link" && attr.rel === "alternate" && "hreflang" in attr) pairs.push([attr.hreflang, attr.href]);
        if (tag === "meta") meta.set(attr.property || attr.name, attr.content);
    }
    const image = meta.get("og:image");
    if (image) checkUrl(image, rel, true);
    else if (meta.has("og:image")) problems.push(`${rel}: empty og:image`);
    if (meta.get("twitter:card") === "summary_large_image") {
        if (!image?.startsWith(SITE_ORIGIN + "/") || image !== meta.get("twitter:image")) {
            problems.push(`${rel}: large card requires matching absolute og:image and twitter:image URLs`);
        }
        if (!meta.get("og:image:alt")?.trim() || meta.get("og:image:alt") !== meta.get("twitter:image:alt")) {
            problems.push(`${rel}: large card requires matching image descriptions`);
        }
        for (const key of ["og:image:width", "og:image:height"]) {
            if (!/^[1-9]\d*$/.test(meta.get(key))) problems.push(`${rel}: invalid ${key}`);
        }
    }
    if (canonical.length !== 1 || canonical[0] !== abs(cleanUrl(rel))) {
        problems.push(`${rel}: expected one canonical for ${abs(cleanUrl(rel))}`);
    }
    problems.push(...checkAlternates(rel, pairs, pages));

    for (const [, href] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) checkUrl(href, rel);
    for (const [, srcset] of html.matchAll(/\ssrcset="([^"]+)"/g)) {
        for (const candidate of srcset.split(",")) checkUrl(candidate.trim().split(/\s+/)[0], rel);
    }
}
