import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import htmlMetaPlugin from "../vite-plugin-html-meta.js";

test("only pages with their own cover receive a large social card", () => {
    const root = import.meta.dirname;
    const meta = {
        siteName: "Site", image: "https://tsv.one/home.jpg", imageAlt: "Home",
        title: "Home", description: "Profile", type: "profile",
        pages: { resume: { title: "Resume" }, "ru/resume": {
            title: "Резюме", image: "https://tsv.one/ru.jpg", imageAlt: "Обложка резюме",
        } },
    };
    const pages = new Set(["index.html", "resume.html", "ru/resume.html"]);
    const plugin = htmlMetaPlugin({ root, meta, pages, posts: {} });
    const tags = (file) => Object.fromEntries(plugin.transformIndexHtml("<html><title></title></html>", {
        filename: join(root, file),
    }).tags.filter(t => t.tag === "meta").map(({ attrs }) => [attrs.name || attrs.property, attrs.content]));
    const home = tags("index.html");
    assert.equal(home["twitter:card"], "summary_large_image");
    assert.equal(home["twitter:image"], meta.image);
    const en = tags("resume.html");
    assert.equal(en["twitter:card"], "summary");
    assert.equal(en["og:image"], undefined);
    assert.equal(en["twitter:image"], undefined);
    const ru = tags("ru/resume.html");
    assert.equal(ru["twitter:card"], "summary_large_image");
    assert.equal(ru["og:image"], meta.pages["ru/resume"].image);
    assert.equal(ru["twitter:image:alt"], "Обложка резюме");
    assert.equal(ru["twitter:image"], ru["og:image"]);
});
