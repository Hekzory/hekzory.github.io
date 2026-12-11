import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { generateShells, sortedPosts } from "../post-data.js";

const fields = { title: "Test", description: "Test description", excerpt: "Test excerpt" };
const post = { datePublished: "2024-02-29T18:00:00+03:00", en: fields, ru: fields };

function fixture(t) {
    const root = mkdtempSync(join(tmpdir(), "posts-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const dir of ["articles", "ru/articles"]) {
        mkdirSync(join(root, dir, "content"), { recursive: true });
        writeFileSync(join(root, dir, "index.html"), "index");
        writeFileSync(join(root, dir, "content/test.html"), "prose");
    }
    writeFileSync(join(root, "articles/test.post.json"), JSON.stringify(post));
    return root;
}

test("only the site's own shells are published and pruned", (t) => {
    const root = fixture(t);
    const draft = join(root, "articles/draft.html");
    writeFileSync(draft, "draft");
    const pages = ["articles/test.html", "ru/articles/test.html"];
    assert.deepEqual([...generateShells(root)], pages);
    assert.deepEqual([...generateShells(root)], pages);
    rmSync(join(root, "articles/test.post.json"));
    assert.equal(generateShells(root).size, 0);
    for (const page of pages) assert.ok(!existsSync(join(root, page)));
    assert.equal(readFileSync(draft, "utf8"), "draft");
});

test("a conflicting draft or invalid record leaves every file alone", (t) => {
    const root = fixture(t);
    const draft = join(root, "ru/articles/test.html");
    writeFileSync(draft, "draft");
    assert.throws(() => generateShells(root), /ru\/articles\/test.html/);
    assert.ok(!existsSync(join(root, "articles/test.html")));
    assert.equal(readFileSync(draft, "utf8"), "draft");

    rmSync(draft);
    generateShells(root);
    rmSync(join(root, "articles/test.post.json"));
    writeFileSync(join(root, "articles/index.post.json"), "{}");
    assert.throws(() => generateShells(root), /reserved slug/);
    assert.equal(readFileSync(join(root, "articles/index.html"), "utf8"), "index");
    assert.ok(existsSync(join(root, "ru/articles/test.html")));
    writeFileSync(join(root, "articles/index.post.json"), '{"slug":"test"}');
    assert.throws(() => generateShells(root), /slug must match/);
});

test("publication data and localized prose are checked before writing shells", (t) => {
    const root = fixture(t);
    const save = (data) => writeFileSync(join(root, "articles/test.post.json"), JSON.stringify(data));
    for (const datePublished of [undefined, "2024-01-01T00:00:00", "2024-02-30T00:00:00Z"]) {
        save({ ...post, datePublished });
        assert.throws(() => generateShells(root), /test.post.json: datePublished/);
    }
    for (const field of ["title", "description", "excerpt"]) {
        save({ ...post, ru: { ...fields, [field]: " " } });
        assert.throws(() => generateShells(root), { message: `[posts] test.post.json: missing ru.${field}` });
    }
    save(post);
    writeFileSync(join(root, "ru/articles/content/test.html"), " ");
    assert.throws(() => generateShells(root), /ru\/articles\/content\/test.html: missing or empty prose/);
    assert.ok(!existsSync(join(root, "articles/test.html")));
});

test("posts sort newest first across midnight and break equal UTC instants by slug", () => {
    const posts = {
        west: { slug: "west", datePublished: "2026-03-04T17:15:00-04:00" },
        east: { slug: "east", datePublished: "2026-03-05T00:15:00+03:00" },
        latest: { slug: "latest", datePublished: "2026-03-04T22:15:00Z" },
    };
    assert.deepEqual(sortedPosts(posts).map((post) => post.slug), ["latest", "east", "west"]);
});
