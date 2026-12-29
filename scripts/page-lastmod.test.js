import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { lastmodCachePlugin, pageLastMod } from "../page-lastmod.js";

function repository(t) {
    const cwd = process.cwd();
    const root = mkdtempSync(join(tmpdir(), "lastmod-"));
    t.after(() => {
        process.chdir(cwd);
        rmSync(root, { force: true, recursive: true });
    });
    process.chdir(root);
    // Never inherit a caller's worktree, index, signing or hook configuration.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
    let day = 1;
    const date = () => `2026-03-${String(day).padStart(2, "0")}T12:00:00+00:00`;
    const git = (...args) => execFileSync("git", args, {
        env: {
            ...env, GIT_CONFIG_GLOBAL: devNull,
            GIT_AUTHOR_NAME: "Test", GIT_COMMITTER_NAME: "Test",
            GIT_AUTHOR_EMAIL: "test@example.org", GIT_COMMITTER_EMAIL: "test@example.org",
            GIT_AUTHOR_DATE: date(), GIT_COMMITTER_DATE: date(),
        },
    });
    const advanceDay = () => day++;
    function commit() {
        git("add", "--all");
        git("commit", "-m", `Изменение ${day}`);
        return advanceDay();
    }
    const json = (file, value) => writeFileSync(file, JSON.stringify(value));
    git("init", "--quiet", "--initial-branch=main");
    mkdirSync("i18n");
    return { root, git, json, commit, advanceDay };
}

test("a watch build resets all caches, dev calls always see the latest commit", (t) => {
    const { root, json, commit } = repository(t);
    const site = { root };
    const dev = { root };
    const plugin = lastmodCachePlugin(site);
    assert.equal(plugin.apply, "build");
    mkdirSync("ru");
    writeFileSync("ru/index.html", "{{t.home.role}}");
    json("i18n/ru.json", { home: { role: "Разработчик" } });
    const initial = commit();
    const day = (options) => Number(pageLastMod(root, "ru/index.html", options).slice(8, 10));
    plugin.buildStart();
    assert.equal(day(site), initial);
    assert.equal(day(dev), initial);
    json("i18n/ru.json", { home: { role: "Инженер" } });
    const updated = commit();
    assert.equal(day(site), initial);
    assert.equal(day(dev), updated);
    // A second plugin can read the page date without traversing HTML again.
    renameSync("ru/index.html", "ru/parked.html");
    assert.equal(pageLastMod(root, "ru\\index.html", site), pageLastMod(root, "ru/index.html", site));
    renameSync("ru/parked.html", "ru/index.html");
    plugin.buildStart();
    assert.equal(day(site), updated);
});

test("JSON history keeps deleted and invalid revisions, localized fields and profile changes", (t) => {
    const { root, json, commit } = repository(t);
    mkdirSync("ru");
    mkdirSync("components");
    for (const file of ["ru/index.html", "ru/resume.html"]) {
        writeFileSync(file, '<load src="components/head-common.html" /><load src="components/profile-image.html" />');
    }
    writeFileSync("components/head-common.html", "<title>Site</title>");
    writeFileSync("components/profile-image.html", "<img>");
    const profile = { contacts: { email: { icon: "ml", label: "Почта" } }, skills: { languages: ["Go"] } };
    const dict = { home: { role: "Инженер" }, resume: { cat: { languages: "Языки" } } };
    const save = () => json("i18n/ru.json", dict);
    json("profile-data.json", profile);
    save();
    const initial = commit();
    const site = { root };
    const plugin = lastmodCachePlugin(site);
    function check(home, resume = home) {
        plugin.buildStart();
        const dates = ["ru/index.html", "ru/resume.html"].map((file) => pageLastMod(root, file, site));
        assert.deepEqual(dates.map((d) => Number(d.slice(8, 10))), [home, resume]);
    }
    writeFileSync("components/head-common.html", "<title>Название</title>");
    writeFileSync("components/profile-image.html", "<img alt='Фото'>");
    dict.other = "Не меняет дату";
    save();
    commit();
    check(initial);
    rmSync("i18n/ru.json");
    commit();
    save();
    check(commit());
    writeFileSync("i18n/ru.json", "{");
    commit();
    save();
    const restored = commit();
    dict.other = "Другое значение";
    save();
    commit();
    check(restored);
    dict.resume.cat.languages = "Языки программирования";
    save();
    const skillsLabel = commit();
    dict.ui = { copy_discord: "Скопировать Discord" };
    save();
    check(commit(), skillsLabel);
    profile.contacts.telegram = { icon: "tg", url: "https://t.me/example" };
    json("profile-data.json", profile);
    const telegram = commit();
    check(telegram);
    profile.contacts.discord = { icon: "ds", username: "example" };
    json("profile-data.json", profile);
    check(commit(), telegram);
    profile.contacts.orcid = { url: "https://orcid.org/example" };
    json("profile-data.json", profile);
    check(commit());
    profile.skills.languages.push("Python");
    json("profile-data.json", profile);
    check(commit());
});

test("blog dates follow the card and the article in each locale, including removals and merges", (t) => {
    const { root, git, json, commit, advanceDay } = repository(t);
    const meta = { siteName: "A", locales: { ru: { siteName: "Б" } } };
    const site = { root, meta };
    const plugin = lastmodCachePlugin(site);
    const post = {
        datePublished: "2026-02-01T00:00:00Z",
        en: { title: "Test", description: "Testing", excerpt: "Intro" },
        ru: { title: "Тест", description: "Проверка", excerpt: "Начало" },
        image: { src: "/pic.png", alt: { en: "Picture", ru: "Фото" } },
    };
    const save = () => json("articles/test.post.json", post);
    const paths = ["articles/index.html", "ru/articles/index.html", "articles/test.html", "ru/articles/test.html"];
    function check(...expectedDays) {
        plugin.buildStart();
        const actual = paths.map((file) => pageLastMod(root, file, site));
        assert.deepEqual(actual.map((timestamp) => Number(timestamp.slice(8, 10))), expectedDays);
    }

    mkdirSync("templates");
    json("meta.json", meta);
    json("i18n/en.json", { art: { title: "Blog" } });
    writeFileSync("templates/list.html", "{{t.art.title}}");
    for (const dir of ["articles", "ru/articles"]) {
        mkdirSync(dir + "/content", { recursive: true });
        writeFileSync(dir + "/index.html", '<load src="templates/list.html" />');
        writeFileSync(dir + "/test.html", `<load src="${dir}/content/test.html" />`);
        writeFileSync(dir + "/content/test.html", "<p>Body</p>{{article_figure}}");
    }
    commit(); // Prose predates the post record.
    save();
    const start = commit();
    post.ru.excerpt = "Новый анонс";
    save();
    const excerpt = commit();
    check(start, excerpt, start, start);

    writeFileSync("ru/articles/content/test.html", "<p>Текст</p>{{article_figure}}");
    const body = commit();
    writeFileSync("templates/list.html", '<h1 id="page-title">{{t.art.title}}</h1>');
    writeFileSync("json-ld.js", "// refactor");
    meta.title = { en: "Profile" };
    meta.pages = { articles: { title: "Blog" } };
    json("meta.json", meta);
    json("i18n/en.json", { art: { title: "Blog" }, person: { name: "A" }, nav: { about: "Me" } });
    const metadata = commit();
    check(metadata, excerpt, start, body);

    post.image.alt.ru = "Новое фото";
    save();
    const alt = commit();
    post.en.description = "New description";
    save();
    const description = commit();
    check(metadata, excerpt, description, alt);
    post.datePublished = "2026-02-02T00:00:00Z";
    save();
    const shared = commit();
    check(shared, shared, shared, shared);

    git("switch", "--quiet", "-c", "translation");
    post.ru.title = "Перевод";
    save();
    commit();
    git("switch", "--quiet", "main");
    git("merge", "--no-ff", "-m", "Добавить перевод", "translation");
    const merge = advanceDay();
    check(shared, merge, shared, merge);

    json("articles/extra.post.json", { en: post.en });
    commit();
    renameSync("articles/extra.post.json", "articles/renamed.post.json");
    const renamed = commit();
    check(renamed, merge, shared, merge);
    rmSync("articles/renamed.post.json");
    const deleted = commit();
    check(deleted, merge, shared, merge);

    const translation = post.ru;
    delete post.ru;
    save();
    commit();
    post.ru = translation;
    save();
    const restored = commit();
    check(deleted, restored, restored, restored);

    post.figure = {
        type: "table", title: { en: "Example", ru: "Пример" },
        columns: [{ label: "Name" }], rows: [["a"]],
    };
    save();
    const table = commit();
    check(deleted, restored, table, table);
    post.figure.title.ru = "Новый пример";
    save();
    check(deleted, restored, table, commit());
    post.figure.rows.push(["b"]);
    save();
    const data = commit();
    check(deleted, restored, data, data);

    git("clone", "--quiet", "--depth=1", "--no-local", ".", "shallow");
    process.chdir("shallow");
    const buildTime = "2026-04-01T10:00:00Z";
    for (const file of paths) {
        assert.equal(pageLastMod(process.cwd(), file, { meta, buildTime }), buildTime);
    }
});
