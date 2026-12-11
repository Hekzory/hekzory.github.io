import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadSiteData } from "../site-data.js";
import injectHtml from "../vite-plugin-html-inject.js";

test("dev reloads shared data and updates generated routes after a valid edit", (t) => {
    const root = mkdtempSync(join(tmpdir(), "site-data-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const write = (file, value) => writeFileSync(join(root, file), JSON.stringify(value));
    for (const dir of ["articles/content", "ru/articles/content", "i18n"]) {
        mkdirSync(join(root, dir), { recursive: true });
    }
    write("meta.json", { siteName: "Original" });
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
});
