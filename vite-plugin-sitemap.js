import path from "node:path";
import { siblings, abs, availableLocales } from "./i18n-paths.js";
import { pageLastMod } from "./page-lastmod.js";

// <lastmod> marks when each page's CONTENT last changed, derived per page from
// its real inputs (composed HTML <load> graph + referenced i18n keys + rendered
// meta keys), git-file-granular. The heavy lifting lives in page-lastmod.js so
// the sitemap, the {{modified}} token, and article:modified_time all agree.

export default function sitemapPlugin(site) {
    return {
        name: "vite-plugin-sitemap",
        apply: "build",
        generateBundle() {
            const { root, pages } = site;

            const body = [...pages]
                .filter((rel) => path.basename(rel) !== "404.html")
                .sort()
                .map((rel) => {
                    const sib = siblings(rel);
                    const loc = abs(sib.clean);
                    const lastmod = pageLastMod(root, rel, site);

                    // Reciprocal hreflang alternates, but only for locales that
                    // actually ship a page — a single-language post must not
                    // advertise a twin URL that 404s (non-reciprocal hreflang).
                    const have = availableLocales(rel, pages);
                    const alts = [];
                    if (have.en)
                        alts.push(`    <xhtml:link rel="alternate" hreflang="en" href="${abs(sib.enPath)}"/>`);
                    if (have.ru)
                        alts.push(`    <xhtml:link rel="alternate" hreflang="ru" href="${abs(sib.ruPath)}"/>`);
                    // x-default points at the English version when it exists, else
                    // the locale that does (keeps the cluster self-consistent).
                    const xdefault = have.en ? sib.enPath : sib.ruPath;
                    alts.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${abs(xdefault)}"/>`);

                    return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n${alts.join("\n")}\n  </url>`;
                })
                .join("\n");
            const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${body}\n</urlset>\n`;
            this.emitFile({ type: "asset", fileName: "sitemap.xml", source: xml });
        },
    };
}
