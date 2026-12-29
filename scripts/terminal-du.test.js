import assert from "node:assert/strict";
import { test } from "node:test";
import { pageWeight } from "../js/terminal-du.js";

const origin = "https://tsv.one";
const entry = (path, encodedBodySize, extras) => ({
    name: origin + path, encodedBodySize, decodedBodySize: 4096, transferSize: 2300, ...extras,
});

test("du counts same-origin encoded bodies once and reports cached bytes as a subset", () => {
    const navigation = [entry("/ru/?lang=ru", 1024)];
    const resource = [
        entry("/assets/martianmono-A.woff2", 2048, { transferSize: 0 }),
        entry("/profile-300.webp", 512, { deliveryType: "cache" }),
        entry("/assets/main-A.css", 128),
        entry("/assets/main-B.js", 128),
        entry("/assets/terminal-0_A.js?x=1", 128),
        entry("/assets/terminal-a-B.css", 128),
        entry("/icon.png", 512),
        { name: "https://other.example/main.js", encodedBodySize: 8192 },
    ];
    const output = pageWeight({ getEntriesByType: type => ({ navigation, resource })[type] }, origin);
    assert.deepEqual(output.split("\n").slice(1), [
        "document  1.0 KiB", "font  2.0 KiB", "photo  512 B", "styles  128 B",
        "JavaScript  128 B", "terminal  256 B", "other  512 B",
        "total  4.5 KiB", "of which cached  2.5 KiB",
    ]);
});

test("du flags unavailable measurements without guessing cache hits or echoing URLs", () => {
    assert.match(pageWeight({}, origin), /unavailable/);
    const entries = [
        entry("/js/terminal.js", 256),
        entry("/css/terminal.css", 0, { decodedBodySize: 0, transferSize: 0 }),
        entry("/profile-318.avif", 512),
        entry("/hidden?private", undefined),
    ];
    const output = pageWeight({ getEntriesByType: t => t === "resource" ? entries : [] }, origin);
    assert.match(output, /terminal  256 B \(1 zero or unavailable\)/);
    assert.match(output, /photo  512 B/);
    assert.match(output, /total  768 B \(2 zero or unavailable\)/);
    assert.match(output, /of which cached  0 B$/);
    assert.doesNotMatch(output, /hidden|private/);
});
