import { readFileSync } from "node:fs";
import path from "node:path";
import { LOCALES, SITE_ORIGIN, abs, cleanUrl, siblingFiles } from "./i18n-paths.js";
import { sortedPosts } from "./post-data.js";

// One link per article, using the English translation when available.
// Keep Markdown link labels intact when a title contains square brackets.
const label = (value) => value.replace(/[\\[\]]/g, "\\$&").replace(/\s+/g, " ");

export function renderLlms({ root, pages, profile, meta, posts }) {
    const articles = [];
    for (const record of sortedPosts(posts)) {
        const routes = siblingFiles(`articles/${record.slug}.html`);
        const locale = LOCALES.find((lang) => pages.has(routes[lang]));
        if (!locale) continue;
        const { title, description, llmsDescription } = record[locale];
        const summary = llmsDescription?.trim() || description;
        articles.push(`- [${label(title)}](${abs(cleanUrl(routes[locale]))}): ${summary.replace(/\s+/g, " ")}`);
    }
    const values = {
        origin: SITE_ORIGIN,
        name: meta.siteName,
        email: meta.authorEmail,
        articles: articles.join("\n"),
        links: ["github", "telegram"].map((key) => {
            const contact = profile.contacts[key];
            return `- [${label(contact.label)}](${contact.url})`;
        }).join("\n"),
    };
    const template = readFileSync(path.join(root, "templates/llms.txt"), "utf8");
    return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
        if (!Object.hasOwn(values, key) || values[key] == null) throw new Error(`[llms.txt] missing ${key}`);
        return values[key];
    });
}

export default function profilePlugin(site) {
    return {
        name: "vite-plugin-profile",
        generateBundle() {
            this.emitFile({ type: "asset", fileName: "llms.txt", source: renderLlms(site) });
        },
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                if (!/^\/llms\.txt(?:\?|$)/.test(req.url)) return next();
                res.setHeader("Content-Type", "text/plain; charset=utf-8");
                res.end(renderLlms(site));
            });
        },
    };
}
