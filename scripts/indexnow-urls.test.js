import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("IndexNow sends only added, removed and genuinely updated URLs", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "indexnow-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    function sitemap(name, dates) {
        const file = join(dir, name);
        const urls = Object.entries(dates).map(([path, date]) =>
            `<url><loc>https://tsv.one/${path}</loc>${date ? `<lastmod>${date}</lastmod>` : ""}</url>`);
        writeFileSync(file, `<urlset>${urls.join("")}</urlset>`);
        return file;
    }

    const prev = sitemap("live.xml", {
        en: "2026-09-24T15:12:24+00:00", ru: "2026-09-25T01:12:24.50+10:00",
        post: "2026-09-24T15:12:24.00001Z", dated: null, same: "2026-09-24", removed: null,
    });
    const next = sitemap("dist.xml", {
        en: "2026-09-24T15:12:24Z", ru: "2026-09-24T15:12:24.5Z",
        post: "2026-09-24T15:12:24.00002Z", dated: "2026-09-24", same: "2026-09-24", added: null,
    });
    const script = fileURLToPath(new URL("./indexnow-urls.js", import.meta.url));
    const urls = JSON.parse(execFileSync(process.execPath, [script, prev, next], { encoding: "utf8" }));
    assert.deepEqual(urls, ["post", "dated", "added", "removed"].map(path => `https://tsv.one/${path}`));
});
