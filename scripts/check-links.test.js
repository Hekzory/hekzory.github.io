import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPageLinks, linkChecker, pageIds } from "./check-links.js";

const head = `<link rel="canonical" href="https://tsv.one/articles/">
    <link rel="alternate" hreflang="en" href="https://tsv.one/articles/">
    <link rel="alternate" hreflang="ru" href="https://tsv.one/ru/articles/">
    <link rel="alternate" hreflang="x-default" href="https://tsv.one/articles/">`;

function check(body, meta = head) {
    const rel = "articles/index.html";
    const problems = [];
    const ids = new Map([
        [rel, pageIds(body, rel, problems)],
        ["ru/articles/index.html", new Set()],
        ["articles/post.html", new Set(["heading"])],
    ]);
    const checkUrl = linkChecker(new Set([...ids.keys(), "image.webp"]), ids, problems);
    checkPageLinks(meta + body, rel, ids, checkUrl, problems);
    return problems;
}

test("resolve relative links against the published URL and look up fragments per document", () => {
    assert.deepEqual(check(`<svg><symbol id="icon"></symbol><use href="#icon"></use></svg>
        <a href="?q=1#icon"></a><a href="post?x=y#%68eading"></a><a href="https://other.example/"></a>
        <img src="../image.webp" srcset="/image.webp 1x, ../image.webp 2x">`), []);
    assert.match(check('<a href="absent"></a>').join(), /missing articles\/absent.html/);
    assert.match(check('<a href="#heading"></a>').join(), /missing fragment in articles\/index.html/);
    assert.match(check('<a id="local" href="post#local"></a>').join(), /missing fragment in articles\/post.html/);
    assert.match(check('<i id="a"></i><i id="a"></i>').join(), /duplicate id/);
});

test("canonical and language alternates must match the exact expected URLs", () => {
    assert.match(check("", head.replace("tsv.one/ru", "tsv.one.example/ru")).join(), /hreflang="ru"/);
    assert.match(check("", head.replace("tsv.one/ru", "tsv.one")).join(), /hreflang="ru"/);
    assert.match(check("", head.replace("tsv.one/articles/", "tsv.one/ru/articles/")).join(), /canonical/);
});

test("picture sources are checked even when the fallback image exists", () => {
    const picture = `<picture>
        <source type="image/avif" srcset="/small.avif 212w, /large.avif 318w">
        <img src="/image.webp">
    </picture>`;
    const problems = check(picture).join();
    assert.match(problems, /missing small.avif/);
    assert.match(problems, /missing large.avif/);
});

test("preview and manifest images must exist on this origin", () => {
    assert.match(check('<meta property="og:image" content="https://tsv.one/gone.jpg">').join(), /missing gone.jpg/);
    const problems = [];
    const checkUrl = linkChecker(new Set(["icon.png"]), new Map(), problems);
    checkUrl("icon.png", "site.webmanifest", true);
    assert.deepEqual(problems, []);
    checkUrl("//tsv.one.example/icon.png", "site.webmanifest", true);
    assert.match(problems.join(), /must be on https:\/\/tsv.one/);
});

test("large social cards have a shared local image, dimensions and alternative text", () => {
    const card = '<meta name="twitter:card" content="summary_large_image">';
    const image = '<meta property="og:image" content="https://tsv.one/image.webp">';
    const meta = card + image + '<meta name="twitter:image" content="https://tsv.one/image.webp">' +
        '<meta property="og:image:alt" content="Обложка"><meta name="twitter:image:alt" content="Обложка">' +
        '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">';
    assert.deepEqual(check(meta), []);
    assert.deepEqual(check('<meta name="twitter:card" content="summary">'), []);
    assert.match(check(card).join(), /matching absolute/);
    assert.match(check(meta.replace("1200", "0")).join(), /invalid og:image:width/);
    assert.match(check(meta.replace("Обложка", "")).join(), /matching image descriptions/);
    assert.match(check(meta.replaceAll("https:\/\/tsv.one", "")).join(), /matching absolute/);
    assert.match(check(meta.replace("image.webp", "gone.webp")).join(), /missing gone.webp/);
});
