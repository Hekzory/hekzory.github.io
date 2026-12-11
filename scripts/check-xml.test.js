import assert from "node:assert/strict";
import { test } from "node:test";
import { checkXml } from "./check-xml.js";

const pages = ["articles/a.html", "ru/articles/b.html", "404.html"];
const date = "2026-03-04T00:00:00Z";
const entry = `<entry><id>https://tsv.one/articles/a</id><published>${date}</published><updated>${date}</updated></entry>`;
const feed = (items) => `<feed xmlns="http://www.w3.org/2005/Atom">
    <id>https://tsv.one/feed.xml</id><updated>${date}</updated>${items}</feed>`;

test("Atom requires a well-formed feed and one dated entry for each published translation", () => {
    const check = (xml) => checkXml("feed.xml", xml, pages, assert.fail);
    check(feed(entry));
    for (const xml of ["broken", "<feed>", "<wrong/>", feed(""), feed(entry + entry),
        feed(entry.replace(date, "null")), feed(entry.replace("/articles/a", "/ru/articles/b"))]) {
        assert.throws(() => check(xml));
    }
});

test("sitemap covers all indexable pages exactly once", () => {
    const url = (slug) => `<url><loc>https://tsv.one/${slug}</loc><lastmod>${date}</lastmod></url>`;
    const check = (body) => checkXml("sitemap.xml",
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`, pages, assert.fail);
    const valid = url("articles/a") + url("ru/articles/b");
    check(valid);
    assert.throws(() => check(""), /missing URLs/);
    assert.throws(() => check(valid + url("articles/a")), /duplicate URL/);
    assert.throws(() => check(valid + url("404")), /unexpected/);
});
