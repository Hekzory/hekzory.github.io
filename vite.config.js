import { defineConfig } from "vite";
import { resolve } from "path";
import { readdirSync } from "node:fs";
import { PAGE_DIRS } from "./i18n-paths.js";
import { generateShells } from "./post-data.js";
import htmlMetaPlugin from "./vite-plugin-html-meta.js";
import sitemapPlugin from "./vite-plugin-sitemap.js";
import feedPlugin from "./vite-plugin-feed.js";
import i18nFanoutPlugin from "./vite-plugin-i18n-fanout.js";
import htmlMinifyPlugin from "./vite-plugin-html-minify.js";
import cleanUrlsPlugin from "./vite-plugin-clean-urls.js";
import devtoolsJsonPlugin from "./vite-plugin-devtools-json.js";
import injectHtml from "./vite-plugin-html-inject.js";

// Vite and the sitemap must publish exactly the same set of pages.
// Hand-written HTML in the post directories is not a public route.
const shells = [...generateShells(import.meta.dirname)];
const pages = PAGE_DIRS.flatMap((dir) => {
    if (dir === "articles" || dir === "ru/articles") {
        return [`${dir}/index.html`, ...shells.filter((rel) => rel.startsWith(dir + "/"))];
    }
    return readdirSync(resolve(import.meta.dirname, dir))
        .filter((name) => name.endsWith(".html"))
        .map((name) => dir ? `${dir}/${name}` : name);
});

export default defineConfig({
    appType: "mpa",
    plugins: [
        // Runs after injectHtml's "pre" pass (components inlined) and before the
        // meta plugin: fills {{t.*}} dictionary tokens + computed locale tokens.
        i18nFanoutPlugin(),
        htmlMetaPlugin(),
        sitemapPlugin({ pages }),
        feedPlugin(),
        injectHtml(),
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
            input: pages.map((rel) => resolve(import.meta.dirname, rel)),
        },
        target: "baseline-widely-available",
        // JS minifier: Vite 8's default (Oxc). Measured against the previous
        // terser passes:5 setup on this codebase: main.js +11 B, terminal.js
        // −59 B gzip — parity, and a faster build. terser itself is still
        // installed: html-minifier depends on it, and Vite resolves it as
        // its optional peer. The build just never calls it.
        minify: "oxc",
    },
});
