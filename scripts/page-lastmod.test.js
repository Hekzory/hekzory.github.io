import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("blog dates follow the card and the article in each locale, including removals and merges", async (t) => {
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
    function commit() {
        git("add", "--all");
        git("commit", "-m", `Изменение ${day}`);
        return day++;
    }
    const meta = { siteName: "A", locales: { ru: { siteName: "Б" } } };
    const json = (file, value) => writeFileSync(file, JSON.stringify(value));
    const post = {
        datePublished: "2026-02-01T00:00:00Z",
        en: { title: "Test", description: "Testing", excerpt: "Intro" },
        ru: { title: "Тест", description: "Проверка", excerpt: "Начало" },
        image: { src: "/pic.png", alt: { en: "Picture", ru: "Фото" } },
    };
    const save = () => json("articles/test.post.json", post);
    const paths = ["articles/index.html", "ru/articles/index.html", "articles/test.html", "ru/articles/test.html"];
    async function check(...expectedDays) {
        // Each import is a fresh build with independent Git caches.
        const { pageLastMod } = await import(`../page-lastmod.js?day=${day}`);
        const actual = paths.map((file) => pageLastMod(root, file, { meta }));
        assert.deepEqual(actual.map((timestamp) => Number(timestamp.slice(8, 10))), expectedDays);
    }

    git("init", "--quiet", "--initial-branch=main");
    mkdirSync("templates");
    mkdirSync("i18n");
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
    await check(start, excerpt, start, start);

    writeFileSync("ru/articles/content/test.html", "<p>Текст</p>{{article_figure}}");
    const body = commit();
    writeFileSync("templates/list.html", '<h1 id="page-title">{{t.art.title}}</h1>');
    writeFileSync("json-ld.js", "// refactor");
    meta.title = { en: "Profile" };
    meta.pages = { articles: { title: "Blog" } };
    json("meta.json", meta);
    json("i18n/en.json", { art: { title: "Blog" }, person: { name: "A" }, nav: { about: "Me" } });
    const metadata = commit();
    await check(metadata, excerpt, start, body);

    post.image.alt.ru = "Новое фото";
    save();
    const alt = commit();
    post.en.description = "New description";
    save();
    const description = commit();
    await check(metadata, excerpt, description, alt);
    post.datePublished = "2026-02-02T00:00:00Z";
    save();
    const shared = commit();
    await check(shared, shared, shared, shared);

    git("switch", "--quiet", "-c", "translation");
    post.ru.title = "Перевод";
    save();
    commit();
    git("switch", "--quiet", "main");
    git("merge", "--no-ff", "-m", "Добавить перевод", "translation");
    const merge = day++;
    await check(shared, merge, shared, merge);

    json("articles/extra.post.json", { en: post.en });
    commit();
    renameSync("articles/extra.post.json", "articles/renamed.post.json");
    const renamed = commit();
    await check(renamed, merge, shared, merge);
    rmSync("articles/renamed.post.json");
    const deleted = commit();
    await check(deleted, merge, shared, merge);

    const translation = post.ru;
    delete post.ru;
    save();
    commit();
    post.ru = translation;
    save();
    const restored = commit();
    await check(deleted, restored, restored, restored);

    git("clone", "--quiet", "--depth=1", "--no-local", ".", "shallow");
    process.chdir("shallow");
    const { pageLastMod } = await import("../page-lastmod.js?shallow");
    const buildTime = "2026-04-01T10:00:00Z";
    for (const file of paths) {
        assert.equal(pageLastMod(process.cwd(), file, { meta, buildTime }), buildTime);
    }
});
