// Single source of truth for articles. One `articles/<slug>.post.json` record
// (bilingual) per post drives everything: the build entry shells, the index
// list + its JSON-LD, each post's <title>/og/article meta, the inline
// BlogPosting JSON-LD, and the git "content last changed" date. Adding a post is
// three files — the record plus articles/content/<slug>.html and its ru/ twin —
// with no value duplicated anywhere. Shared by vite.config (shell generation),
// the i18n-fanout, the meta plugin, and page-lastmod.

import { readdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import { jsonLd } from "./json-ld.js";
import { pick } from "./meta-resolve.js";

// Slugs become filesystem paths, URL segments, an HTML attribute, and JSON-LD
// strings, so we constrain them at load time — one guard covers every sink.
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

// HTML text / double-quoted-attribute escape for record strings.
export const esc = (s) =>
    String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

// Atom timestamps must include an offset. Date.parse accepts dates such as
// February 30 and rolls them into March, so round-trip the calendar day too.
export function isTimestamp(value) {
    return typeof value === "string" &&
        /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
        Number.isFinite(Date.parse(value)) &&
        new Date(value.slice(0, 10)).toISOString().slice(0, 10) === value.slice(0, 10);
}

// All posts as { slug: record }, read fresh from articles/*.post.json. The
// records are tiny and few, so we don't cache (keeps `vite dev` honest when a
// record is edited). slug defaults to the filename if the record omits it, and
// is validated so it can never break a path, attribute, URL, or JSON-LD string.
export function loadPosts(root) {
    const dir = path.resolve(root, "articles");
    const out = Object.create(null);
    const files = readdirSync(dir).filter((f) => f.endsWith(".post.json"));
    for (const f of files) {
        const fallback = f.slice(0, -".post.json".length);
        let rec;
        try {
            rec = JSON.parse(readFileSync(path.join(dir, f), "utf-8"));
        } catch (e) {
            throw new Error(`[posts] ${f}: ${e.message}`);
        }
        if (!rec || typeof rec !== "object" || Array.isArray(rec)) throw new Error(`[posts] ${f}: expected an object`);
        if (rec.slug === undefined) rec.slug = fallback;
        if (!SLUG_RE.test(rec.slug)) {
            throw new Error(`[posts] ${f}: invalid slug "${rec.slug}" (use lowercase letters, digits, and hyphens)`);
        }
        if (rec.slug === "index" || rec.slug === "404") {
            throw new Error(`[posts] ${f}: reserved slug "${rec.slug}"`);
        }
        // One filename per route also makes duplicate slugs impossible.
        if (rec.slug !== fallback) throw new Error(`[posts] ${f}: slug must match filename "${fallback}"`);
        if (!isTimestamp(rec.datePublished)) {
            throw new Error(`[posts] ${f}: datePublished must be a timestamp with a timezone`);
        }
        out[rec.slug] = rec;
    }
    return out;
}

// Slug for an article *post* entry path ("articles/<slug>.html" or its ru twin),
// else null (the index and every non-article page resolve to null).
export function postSlug(rel) {
    const m = rel.replace(/\\/g, "/").match(/^(?:ru\/)?articles\/([^/]+)\.html$/);
    if (!m || m[1] === "index") return null;
    return m[1];
}

// The record's per-locale fields flattened for one locale.
export function postLocaleData(record, locale) {
    const loc = record[locale] || record.en || {};
    return {
        title: loc.title ?? "",
        excerpt: loc.excerpt ?? "",
        description: loc.description ?? "",
        section: pick(record.section, locale) ?? "",
        tags: pick(record.tags, locale) ?? [],
        datePublished: record.datePublished ?? null,
    };
}

// HTML-escaped post tokens for the article template's text/attribute sinks
// (<h1>{{title}}</h1>, <time datetime="{{published}}">{{date}}</time>), so a
// record string can't inject markup. The JSON-LD path is handled separately by
// buildPostJsonLd (JSON-encoded), never by raw token substitution.
export function postHtmlTokens(record, locale) {
    const d = postLocaleData(record, locale);
    return {
        title: esc(d.title),
        date: esc(displayDate(d.datePublished, locale)),
        published: esc(d.datePublished ?? ""),
    };
}

// The in-body <figure> for a post, built from the record's optional `image`
// (single-sourced with the og:image + JSON-LD ImageObject). Emitted where the
// prose drops the {{article_figure}} token, so the author controls placement;
// "" for a post without an image. alt/caption are locale-resolved; src/alt/
// caption are HTML-escaped, and width/height (from the record) curb upscaling and
// reserve space (no layout shift). loading=lazy since figures sit below the fold.
export function buildPostFigure(record, locale) {
    const img = record.image;
    if (!img || !img.src) return "";
    const alt = pick(img.alt, locale) ?? "";
    const caption = pick(img.caption, locale);
    const dim = (k) => (img[k] ? ` ${k}="${esc(img[k])}"` : "");
    return (
        `<figure class="article-figure">` +
        `<img src="${esc(img.src)}"${dim("width")}${dim("height")} alt="${esc(alt)}" loading="lazy" decoding="async" />` +
        (caption ? `<figcaption>${esc(caption)}</figcaption>` : "") +
        `</figure>`
    );
}

// Human display date derived from datePublished, so the calendar date lives in
// exactly one place. We read the YYYY-MM-DD off the ISO string and format it in
// UTC, so the build machine's timezone can never shift the day.
function displayDate(iso, locale) {
    if (!iso) return "";
    const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    const fmt = new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
    });
    // ru-RU yields a trailing " г." — drop it to match the site's house style.
    return fmt.format(date).replace(/\s*г\.$/, "");
}

// Posts newest-first, for listings (ISO dates sort lexically); slug breaks ties
// so equal-date posts have a stable, filesystem-independent order. Exported so
// the feed plugin orders entries exactly like the index cards do.
export function sortedPosts(posts) {
    return Object.values(posts).sort(
        (a, b) =>
            (b.datePublished || "").localeCompare(a.datePublished || "") ||
            a.slug.localeCompare(b.slug)
    );
}

// The <li> cards for the articles index, fully resolved + escaped for one locale.
export function indexCards(posts, locale, base) {
    return sortedPosts(posts)
        .map((rec) => {
            const d = postLocaleData(rec, locale);
            const titleId = `post-title-${rec.slug}`;
            return (
                `<li class="tile article-card">` +
                `<span class="article-card-meta"><time datetime="${esc(rec.datePublished)}">${esc(
                    displayDate(rec.datePublished, locale)
                )}</time></span>` +
                `<h2 class="article-card-title" id="${titleId}">` +
                `<a href="${base}/articles/${rec.slug}" aria-labelledby="${titleId}">${esc(d.title)}</a></h2>` +
                `<p class="article-card-excerpt">${esc(d.excerpt)}</p></li>`
            );
        })
        .join("");
}

// Keep the ItemList in the same order as the visible cards.
export function indexItems(posts, locale, origin, base) {
    return sortedPosts(posts).map((rec, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: `${origin}${base}/articles/${rec.slug}`,
        name: postLocaleData(rec, locale).title,
    }));
}

// The complete inline JSON-LD (@graph: BlogPosting + BreadcrumbList) for a post,
// assembled as objects and JSON-encoded so every record string is escaped by
// construction — nothing reaches the page through raw token substitution.
export function buildPostJsonLd({ record, locale, canonical, origin, base, blogName, crumbHome, personName, modified }) {
    const d = postLocaleData(record, locale);
    // personName is the locale's dictionary name (person.name), so a Russian post
    // names its author in Cyrillic like the rest of the ru/ tree.
    const person = { "@type": "Person", "@id": `${origin}/#person`, name: personName };
    // Optional article image as an ImageObject (absolute url), single-sourced with
    // the og:image and the in-body <figure> from the same record.image.
    const imageObj = record.image?.src
        ? {
              "@type": "ImageObject",
              url: `${origin}${record.image.src}`,
              ...(record.image.width ? { width: record.image.width } : {}),
              ...(record.image.height ? { height: record.image.height } : {}),
          }
        : null;
    const graph = [
        {
            "@type": "BlogPosting",
            "@id": `${canonical}#article`,
            url: canonical,
            headline: d.title,
            description: d.description,
            ...(imageObj ? { image: imageObj } : {}),
            // Section + tags already drive og:article:section / og:article:tag;
            // the same locale-resolved values are what schema.org calls
            // articleSection and keywords, so single-source them here too.
            ...(d.section ? { articleSection: d.section } : {}),
            ...(d.tags.length ? { keywords: d.tags } : {}),
            datePublished: d.datePublished,
            dateModified: modified,
            inLanguage: locale,
            author: { ...person, url: `${origin}/` },
            publisher: person,
            isPartOf: {
                "@type": "Blog",
                "@id": `${origin}${base}/articles/#blog`,
                name: blogName,
                url: `${origin}${base}/articles/`,
            },
            mainEntityOfPage: { "@type": "WebPage", "@id": canonical },
        },
        {
            "@type": "BreadcrumbList",
            "@id": `${canonical}#breadcrumb`,
            itemListElement: [
                { "@type": "ListItem", position: 1, name: crumbHome, item: `${origin}${base}/` },
                { "@type": "ListItem", position: 2, name: blogName, item: `${origin}${base}/articles/` },
                { "@type": "ListItem", position: 3, name: d.title },
            ],
        },
    ];
    return jsonLd(graph);
}

// One-line route shell for an article post. Vite's MPA needs an HTML entry per
// route, and html-inject needs the prose path as a {=$content} param, so we
// generate these from the manifest rather than hand-authoring them (they're
// gitignored). The waybar breadcrumb derives the slug from the route, so no
// slug param is needed here.
const shell = (content) =>
    `<load src="templates/article-post.html" content="${content}" />\n`;

// Validate the full plan before changing anything. Only an exact shell for
// its own path is ours to remove. A hand-written draft can coexist with the
// generated files, but must never become a build entry or be overwritten.
export function generateShells(root) {
    const posts = loadPosts(root);
    const dirs = ["articles", "ru/articles"];
    const routes = new Map();
    for (const [slug, record] of Object.entries(posts)) {
        const before = routes.size;
        for (const dir of dirs) {
            const content = `${dir}/content/${slug}`;
            const locale = dir === "articles" ? "en" : "ru";
            const file = path.resolve(root, `${content}.html`);
            const hasProse = existsSync(file);
            if (!hasProse && !record[locale]) continue;
            if (!hasProse || !readFileSync(file, "utf8").trim()) {
                throw new Error(`[posts] ${content}.html: missing or empty prose`);
            }
            for (const field of ["title", "description", "excerpt"]) {
                const value = record[locale]?.[field];
                if (typeof value !== "string" || !value.trim()) {
                    throw new Error(`[posts] ${slug}.post.json: missing ${locale}.${field}`);
                }
            }
            routes.set(`${dir}/${slug}.html`, shell(content));
        }
        if (routes.size === before) throw new Error(`[posts] ${slug}: no prose found in either locale`);
    }

    const stale = [];
    const missing = new Map(routes);
    for (const dir of dirs) {
        for (const entry of readdirSync(path.resolve(root, dir), { withFileTypes: true })) {
            const rel = `${dir}/${entry.name}`;
            const slug = postSlug(rel);
            if (!slug || !SLUG_RE.test(slug)) continue;
            const file = path.resolve(root, rel);
            if (entry.isFile() && readFileSync(file, "utf8") === shell(`${dir}/content/${slug}`)) {
                if (!missing.delete(rel)) stale.push(file);
            } else if (slug in posts) {
                throw new Error(`[posts] ${rel}: refusing to overwrite a hand-written file`);
            }
        }
    }

    for (const [rel, body] of missing) writeFileSync(path.resolve(root, rel), body, { flag: "wx" });
    for (const file of stale) rmSync(file);
    return new Set(routes.keys());
}
