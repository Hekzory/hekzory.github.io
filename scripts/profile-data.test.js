import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import profile from "../profile-data.json" with { type: "json" };
import ru from "../i18n/ru.json" with { type: "json" };
import i18nFanoutPlugin from "../vite-plugin-i18n-fanout.js";
import profilePlugin from "../vite-plugin-profile.js";

const root = join(import.meta.dirname, "..");

test("profile edits reach localized contacts, print, skills and JSON-LD together", () => {
    const data = structuredClone(profile);
    data.contacts.github.url = "https://example.org/a";
    data.contacts.discord.username = "x<&";
    data.skills.testing = ['Test "<&'];
    const site = {
        root, profile: data, meta: { authorEmail: "name@example.org" },
        dictionaries: { ru }, pages: new Set(["ru/index.html", "ru/resume.html"]),
    };
    const plugin = i18nFanoutPlugin(site);
    const render = (file, html) => plugin.transformIndexHtml(html, { filename: join(root, "ru", file) });
    const home = render("index.html", "{{profile_contacts}}");
    const [resume, skills, ld] = render("resume.html", "{{profile_contacts}}\n{{skill_groups}}\n{{profile_ld}}").split("\n");
    for (const html of [home, resume]) {
        assert.match(html, /href="https:\/\/example.org\/a"/);
        assert.match(html, /href="mailto:name@example.org"/);
        assert.ok(html.includes(`data-copy-label="${ru.ui.copy_email}"`));
        assert.ok(html.includes(`data-copied="${ru.ui.copied_address}"`));
    }
    assert.ok(home.includes(`data-copied="${ru.ui.copied_username}"`));
    assert.match(home, /data-content="x&lt;&amp;"[^>]* hidden>/);
    assert.match(home, /Discord: x&lt;&amp;/);
    assert.doesNotMatch(home, /data-print=/);
    assert.doesNotMatch(resume, /discord|yandex/i);
    assert.match(resume, /data-print="example.org\/a"/);
    assert.match(resume, /data-print="name@example.org"/);
    assert.ok(skills.includes(ru.resume.cat.testing));
    assert.match(skills, /Test &quot;&lt;&amp;/);
    const person = JSON.parse(ld)["@graph"].find((node) => node["@type"] === "Person");
    assert.ok(person.knowsAbout.includes(data.skills.testing[0]));
    assert.ok(person.sameAs.includes(data.contacts.github.url));
    assert.ok(person.sameAs.includes(data.contacts.orcid.url));
    assert.equal(person.email, site.meta.authorEmail);
});

test("dev and build llms.txt use published posts in order and refreshed contact data", () => {
    const site = {
        root, profile, meta: { siteName: "Name", authorEmail: "name@example.org" },
        pages: new Set(["articles/both.html", "ru/articles/both.html", "ru/articles/ru.html"]),
        posts: {
            both: { slug: "both", datePublished: "2026-01-01T00:00:00Z",
                en: { title: "Test [post]", description: "Normal", llmsDescription: "Short" },
                ru: { title: "Перевод", description: "Перевод" } },
            ru: { slug: "ru", datePublished: "2026-01-02T00:00:00Z", ru: { title: "Тест", description: "Текст" } },
            draft: { slug: "draft", datePublished: "2026-01-03T00:00:00Z", en: { title: "Draft" } },
        },
    };
    const plugin = profilePlugin(site);
    let asset, handle;
    plugin.generateBundle.call({ emitFile: (item) => { asset = item; } });
    assert.equal(asset.fileName, "llms.txt");
    assert.ok(asset.source.includes("[Тест](https://tsv.one/ru/articles/ru): Текст\n- [Test \\[post\\]](https://tsv.one/articles/both): Short"));
    assert.doesNotMatch(asset.source, /Draft|Перевод|Normal|\{\{/);
    assert.ok(asset.source.includes(profile.contacts.github.url));
    plugin.configureServer({ middlewares: { use: (handler) => { handle = handler; } } });
    site.meta.authorEmail = "new@example.org";
    let body;
    handle({ url: "/llms.txt?version=1" }, {
        setHeader: (name, value) => assert.deepEqual([name, value], ["Content-Type", "text/plain; charset=utf-8"]),
        end: (text) => { body = text; },
    }, assert.fail);
    assert.equal(body, asset.source.replace("name@example.org", "new@example.org"));
});
