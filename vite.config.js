import { defineConfig } from "vite";
import { resolve } from "path";
import { loadSiteData } from "./site-data.js";
import { lastmodCachePlugin } from "./page-lastmod.js";
import htmlMetaPlugin from "./vite-plugin-html-meta.js";
import sitemapPlugin from "./vite-plugin-sitemap.js";
import feedPlugin from "./vite-plugin-feed.js";
import profilePlugin from "./vite-plugin-profile.js";
import i18nFanoutPlugin from "./vite-plugin-i18n-fanout.js";
import htmlMinifyPlugin from "./vite-plugin-html-minify.js";
import cleanUrlsPlugin from "./vite-plugin-clean-urls.js";
import devtoolsJsonPlugin from "./vite-plugin-devtools-json.js";
import injectHtml from "./vite-plugin-html-inject.js";

export default defineConfig(() => {
    const site = loadSiteData(import.meta.dirname);
    return {
        appType: "mpa",
        plugins: [
            lastmodCachePlugin(site),
            // Runs after injectHtml's "pre" pass (components inlined) and before the
            // meta plugin: fills {{t.*}} dictionary tokens + computed locale tokens.
            i18nFanoutPlugin(site),
            htmlMetaPlugin(site),
            sitemapPlugin(site),
            feedPlugin(site),
            profilePlugin(site),
            injectHtml(site),
            // Final HTML minification (generateBundle, after every transform above);
            // it also compacts the inline JSON-LD and speculation rules.
            htmlMinifyPlugin(),
            // Dev + preview only: GitHub Pages-style directory indexes.
            cleanUrlsPlugin(),
            // Dev + preview only: Chrome DevTools workspace probe (silences its console noise).
            devtoolsJsonPlugin(),
            // No precompression: GitHub Pages never serves .br/.gz files.
        ],
        json: {
            stringify: true,
        },
        build: {
            modulePreload: { polyfill: false },
            rolldownOptions: {
                input: Array.from(site.pages, (rel) => resolve(site.root, rel)),
            },
            target: "baseline-widely-available",
            // JS minifier: Vite 8's default (Oxc). Measured against the previous
            // terser passes:5 setup on this codebase: main.js +11 B, terminal.js
            // −59 B gzip — parity, and a faster build. terser itself is still
            // installed: html-minifier depends on it, and Vite resolves it as
            // its optional peer. The build just never calls it.
            minify: "oxc",
        },
    };
});
