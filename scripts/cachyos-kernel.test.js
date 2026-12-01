import assert from "node:assert/strict";
import { test } from "node:test";
import { latestKernelRelease } from "../cachyos-kernel.js";

function packageResponse(version, name = "linux-cachyos") {
    return Response.json({ package: {
        repo_name: "cachyos-v3", pkg_arch: "x86_64_v3", pkg_name: name, pkg_version: version,
    } });
}

test("the published kernel release includes the package revision and excludes the pacman epoch", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", () => packageResponse("1:7.4-2.1"));
    assert.equal(await latestKernelRelease(), "7.4.0-2.1-cachyos");
    fetch.mock.mockImplementation(() => packageResponse("7.4.1-3"));
    assert.equal(await latestKernelRelease(), "7.4.1-3-cachyos");
});

test("a temporary API outage gets one retry", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", () => packageResponse("7.4.1-2"));
    fetch.mock.mockImplementationOnce(() => new Response(null, { status: 503 }));
    assert.equal(await latestKernelRelease(), "7.4.1-2-cachyos");
    assert.equal(fetch.mock.callCount(), 2);
});

test("an unavailable package API or unexpected package metadata rejects the lookup", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", () => new Response(null, { status: 503 }));
    await assert.rejects(latestKernelRelease, /HTTP 503/);
    assert.equal(fetch.mock.callCount(), 2);
    fetch.mock.mockImplementation(() => packageResponse("7.4.1-2", "linux-cachyos-lts"));
    await assert.rejects(latestKernelRelease, /Unexpected package metadata/);
    fetch.mock.mockImplementation(() => packageResponse("7.4-rc1"));
    await assert.rejects(latestKernelRelease, /Unexpected stable kernel version/);
});
