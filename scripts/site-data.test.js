import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadSiteData } from "../site-data.js";
import injectHtml from "../vite-plugin-html-inject.js";
import i18nFanoutPlugin from "../vite-plugin-i18n-fanout.js";

test("dev reloads shared data and updates generated routes after a valid edit", (t) => {
    const root = mkdtempSync(join(tmpdir(), "site-data-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const write = (file, value) => writeFileSync(join(root, file), JSON.stringify(value));
    for (const dir of ["articles/content", "ru/articles/content", "i18n"]) {
        mkdirSync(join(root, dir), { recursive: true });
    }
    write("meta.json", { siteName: "Original" });
    write("profile-data.json", { contacts: {}, skills: {} });
    write("i18n/en.json", {});
    write("i18n/ru.json", {});
    const site = loadSiteData(root);
    const previous = loadSiteData(root);
    const plugin = injectHtml(site);
    const send = t.mock.fn();
    const update = (file) => plugin.hotUpdate.call(
        { environment: { name: "client", hot: { send } } }, { file: join(root, file) },
    );

    write("meta.json", { siteName: "Updated" });
    update("meta.json");
    assert.equal(site.meta.siteName, "Updated");
    assert.equal(previous.meta.siteName, "Original");
    write("i18n/ru.json", { title: "Тест" });
    update("i18n/ru.json");
    assert.equal(site.dictionaries.ru.title, "Тест");
    assert.equal(send.mock.callCount(), 2);

    const file = "articles/test.post.json";
    const prose = "articles/content/test.html";
    const route = "articles/test.html";
    const en = { title: "Post", description: "Test", excerpt: "Intro" };
    write(file, { datePublished: "2026-01-02T00:00:00Z", en });
    assert.throws(() => update(file), /missing or empty prose/);
    assert.ok(!site.posts.test);
    assert.equal(send.mock.callCount(), 2);
    writeFileSync(join(root, prose), "<p>Body</p>");
    update(prose);
    assert.ok(site.pages.has(route));
    assert.ok(existsSync(join(root, route)));
    assert.equal(site.posts.test.en.title, "Post");
    assert.deepEqual(send.mock.calls.at(-1).arguments, [{ type: "full-reload", path: "*" }]);

    rmSync(join(root, file));
    update(file);
    assert.ok(!site.pages.has(route));
    assert.ok(!existsSync(join(root, route)));
    update(route);
    assert.equal(send.mock.callCount(), 4);
    write("profile-data.json", { contacts: {}, skills: { languages: ["Go"] } });
    update("profile-data.json");
    assert.deepEqual(site.profile.skills.languages, ["Go"]);
    assert.equal(send.mock.callCount(), 5);
});

test("article cards and JSON-LD only list published translations in the same order", () => {
    const root = import.meta.dirname;
    const dict = { art: { title: "Blog", intro: "Intro", crumb_home: "Home" }, person: { name: "Author" } };
    const fields = { title: "Title", description: "Description", excerpt: "Text" };
    const posts = {
        both: { slug: "both", datePublished: "2026-01-01T00:00:00Z", en: fields, ru: fields },
        en: { slug: "en", datePublished: "2026-02-01T00:00:00Z", en: fields },
        ru: { slug: "ru", datePublished: "2026-03-01T00:00:00Z", ru: fields },
    };
    const pages = new Set(["articles/both.html", "ru/articles/both.html", "articles/en.html", "ru/articles/ru.html"]);
    const plugin = i18nFanoutPlugin({ root, posts, pages, dictionaries: { en: dict, ru: dict } });
    for (const [dir, lang] of [["articles", "en"], ["ru/articles", "ru"]]) {
        const [cards, json] = plugin.transformIndexHtml("{{article_list}}\n{{index_ld}}",
            { filename: join(root, dir, "index.html") }).split("\n");
        const paths = [`/${dir}/${lang}`, `/${dir}/both`];
        assert.deepEqual(Array.from(cards.matchAll(/href="([^"]+)"/g), m => m[1]), paths);
        const items = JSON.parse(json)["@graph"].find(node => node["@type"] === "ItemList").itemListElement;
        assert.deepEqual(items.map(({ position, url }) => [position, url]),
            paths.map((path, i) => [i + 1, `https://tsv.one${path}`]));
    }
});

test("language suggestions require a published counterpart; manual switches still work", () => {
    const root = import.meta.dirname;
    const pages = new Set(["404.html", "index.html", "ru/index.html", "ru/resume.html"]);
    const plugin = i18nFanoutPlugin({ root, posts: {}, pages, dictionaries: { en: {}, ru: {} } });
    const links = (rel) => plugin.transformIndexHtml("{{en_href}}|{{ru_href}}|{{alt_href}}",
        { filename: join(root, rel) });
    assert.equal(links("404.html"), "/404|/ru/|");
    assert.equal(links("ru/resume.html"), "/|/ru/resume|");
    assert.equal(links("index.html"), "/|/ru/|/ru/");
    assert.equal(links("ru/index.html"), "/|/ru/|/");
});
