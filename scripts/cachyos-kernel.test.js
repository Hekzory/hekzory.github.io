import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { latestKernelRelease } from "../cachyos-kernel.js";

beforeEach((t) => {
    const saved = process.env.SKIP_CACHYOS;
    delete process.env.SKIP_CACHYOS;
    t.after(() => {
        if (saved === undefined) delete process.env.SKIP_CACHYOS;
        else process.env.SKIP_CACHYOS = saved;
    });
});

test("SKIP_CACHYOS=1 uses the unversioned label without a request or retry", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", () => packageResponse("7.4.1-3"));
    const wait = t.mock.fn();
    process.env.SKIP_CACHYOS = "1";
    assert.equal(await latestKernelRelease({ wait }), "linux-cachyos");
    assert.equal(fetch.mock.callCount(), 0);
    assert.equal(wait.mock.callCount(), 0);
    process.env.SKIP_CACHYOS = "0";
    assert.equal(await latestKernelRelease({ wait }), "7.4.1-3-cachyos");
});

function packageResponse(version, name = "linux-cachyos") {
    return Response.json({ package: {
        repo_name: "cachyos-v3", pkg_arch: "x86_64_v3", pkg_name: name, pkg_version: version,
    } });
}

test("the published kernel release includes the package revision and excludes the pacman epoch", async (t) => {
    const wait = t.mock.fn();
    const fetch = t.mock.method(globalThis, "fetch", () => packageResponse("1:7.4-2.1"));
    assert.equal(await latestKernelRelease({ wait }), "7.4.0-2.1-cachyos");
    fetch.mock.mockImplementation(() => packageResponse("7.4.1-3"));
    assert.equal(await latestKernelRelease({ wait }), "7.4.1-3-cachyos");
    assert.equal(wait.mock.callCount(), 0);
});

test("a temporary API outage gets one retry", async (t) => {
    const wait = t.mock.fn();
    const fetch = t.mock.method(globalThis, "fetch", () => packageResponse("7.4.1-2"));
    fetch.mock.mockImplementationOnce(() => new Response(null, { status: 503 }));
    assert.equal(await latestKernelRelease({ wait }), "7.4.1-2-cachyos");
    assert.equal(fetch.mock.callCount(), 2);
    assert.deepEqual(wait.mock.calls.map((call) => call.arguments), [[500]]);
});

test("two transient failures warn once and leave out the kernel version", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch");
    for (const [reason, request] of [
        ["HTTP 503", () => new Response(null, { status: 503 })],
        ["HTTP 429", () => new Response(null, { status: 429 })],
        ["timeout", () => { throw new DOMException("timed out", "TimeoutError"); }],
        ["ECONNRESET", () => { throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }); }],
    ]) {
        const wait = t.mock.fn();
        const warn = t.mock.fn();
        fetch.mock.mockImplementation(request);
        fetch.mock.resetCalls();
        assert.equal(await latestKernelRelease({ wait, warn }), "linux-cachyos");
        assert.equal(fetch.mock.callCount(), 2);
        assert.deepEqual(wait.mock.calls.map((call) => call.arguments), [[500]]);
        assert.equal(warn.mock.callCount(), 1);
        assert.ok(warn.mock.calls[0].arguments[0].includes(reason));
    }
});

test("permanent HTTP, TLS and invalid response errors are not retried or hidden", async (t) => {
    const wait = t.mock.fn();
    const warn = t.mock.fn();
    const fetch = t.mock.method(globalThis, "fetch", () => new Response(null, { status: 404 }));
    await assert.rejects(latestKernelRelease({ wait, warn }), /HTTP 404/);
    fetch.mock.mockImplementation(() => { throw new TypeError("fetch failed", { cause: { code: "CERT_HAS_EXPIRED" } }); });
    await assert.rejects(latestKernelRelease({ wait, warn }), /fetch failed/);
    fetch.mock.mockImplementation(() => new Response("broken"));
    await assert.rejects(latestKernelRelease({ wait, warn }), SyntaxError);
    fetch.mock.mockImplementation(() => packageResponse("7.4.1-2", "linux-cachyos-lts"));
    await assert.rejects(latestKernelRelease({ wait, warn }), /Unexpected package metadata/);
    fetch.mock.mockImplementation(() => packageResponse("7.4-rc1"));
    await assert.rejects(latestKernelRelease({ wait, warn }), /Unexpected stable kernel version/);
    assert.equal(wait.mock.callCount(), 0);
    assert.equal(warn.mock.callCount(), 0);
});
