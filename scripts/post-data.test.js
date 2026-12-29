import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildPostFigure, generateShells, loadPosts, sortedPosts } from "../post-data.js";
import feedPlugin from "../vite-plugin-feed.js";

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

const image = {
    src: "/example.webp", width: 400, height: 200,
    alt: { en: "Example", ru: 'Фото "А"' }, caption: { en: "Caption", ru: "Подпись" },
};
const table = {
    type: "table", title: { en: "Tools", ru: "Утилиты" },
    columns: [{ label: { en: "Tool", ru: "Утилита" }, format: "code" }, { label: "ms", format: "number" }],
    rows: [[["a < b", "a & b"], 0], [{ en: "run", ru: "пуск" }, "1.50"]],
};

test("one prose slot supports images and tables independently of the social preview", () => {
    assert.equal(buildPostFigure({}, "en"), "");
    const img = buildPostFigure({ image }, "ru");
    assert.match(img, /<img src="\/example.webp" width="400" height="200" alt="Фото &quot;А&quot;" loading="lazy"/);
    assert.equal(buildPostFigure({ image, figure: { type: "image" } }, "ru"), img);
    const html = buildPostFigure({ image, figure: table }, "ru");
    for (const output of [img, html]) assert.match(output, /<figcaption>Подпись<\/figcaption>/);
    assert.doesNotMatch(html, /<img|example.webp/);
    assert.match(html, /<caption>Утилиты<\/caption>/);
    assert.match(html, /<th scope="col"[^>]*>Утилита<\/th>/);
    assert.match(html, /<code>a &lt; b<\/code> · <code>a &amp; b<\/code>/);
    assert.match(html, /<code>пуск<\/code>/);
    assert.match(html, />0<\/td>/);
    assert.match(buildPostFigure({ figure: { ...table, caption: "A & B" } }, "en"), /<figcaption>A &amp; B<\/figcaption>/);
});

test("a bad figure fails with its source before shells are written", (t) => {
    const root = fixture(t);
    for (const [change, reason] of [
        [{ type: "unknown" }, /expected image or table/],
        [{ type: "image" }, /missing image.src/],
        [{ title: { ru: "Только по-русски" } }, /missing table title/],
        [{ columns: [] }, /expected columns and rows/],
        [{ columns: [{ label: "A", format: "html" }] }, /invalid column/],
        [{ rows: [["one"]] }, /row 1 must have 2 cells/],
        [{ rows: [["ok", {}]] }, /row 1, column 2/],
    ]) {
        const rec = { ...post, figure: { ...table, ...change } };
        writeFileSync(join(root, "articles/test.post.json"), JSON.stringify(rec));
        assert.throws(() => generateShells(root), (err) => {
            assert.match(err.message, /test\.post\.json: en figure/);
            assert.match(err.message, reason);
            return true;
        });
        assert.ok(!existsSync(join(root, "articles/test.html")));
    }
});

test("Atom keeps literal template syntax in table cells and absolute URLs for image figures", (t) => {
    const root = fixture(t);
    const posts = loadPosts(root);
    const pages = generateShells(root, posts);
    const record = posts.test;
    record.image = image;
    record.figure = { ...table, rows: [["$& {{base}} {{example}}", 1]] };
    for (const dir of ["articles", "ru/articles"]) {
        writeFileSync(join(root, dir, "content/test.html"), "{{article_figure}}");
    }
    const site = { root, posts, pages, meta: {}, dictionaries: {}, lastmodCache: { shallow: true }, buildTime: post.datePublished };
    const feeds = {};
    const render = () => feedPlugin(site).generateBundle.call({
        emitFile({ fileName, source }) { feeds[fileName] = source; },
    });
    render();
    assert.match(feeds["feed.xml"], /&lt;caption&gt;Tools&lt;\/caption&gt;/);
    assert.match(feeds["ru/feed.xml"], /&lt;caption&gt;Утилиты&lt;\/caption&gt;/);
    for (const feed of Object.values(feeds)) {
        assert.ok(feed.includes("$&amp;amp; {{base}} {{example}}"));
        assert.ok(!feed.includes("example.webp"));
    }
    delete record.figure;
    render();
    for (const feed of Object.values(feeds)) assert.ok(feed.includes("https://tsv.one/example.webp"));
});
