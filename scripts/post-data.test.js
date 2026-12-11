import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { generateShells } from "../post-data.js";

function fixture(t) {
    const root = mkdtempSync(join(tmpdir(), "posts-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const dir of ["articles", "ru/articles"]) {
        mkdirSync(join(root, dir, "content"), { recursive: true });
        writeFileSync(join(root, dir, "index.html"), "index");
        writeFileSync(join(root, dir, "content/test.html"), "prose");
    }
    writeFileSync(join(root, "articles/test.post.json"), "{}");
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
