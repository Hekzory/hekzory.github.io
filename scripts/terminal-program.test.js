import assert from "node:assert/strict";
import { test } from "node:test";
import { Playback, catOutput, moscowTime, selectEasterEgg, selectScenario, terminalPath } from "../js/terminal-program.js";

test("a long pause holds the current step without advancing subsequent delays", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const run = new Playback();
    const output = [];
    const script = (async () => {
        for (const char of "abc") {
            await run.wait(50);
            output.push(char);
        }
    })();
    t.mock.timers.tick(20);
    run.paused = true;
    t.mock.timers.tick(30000);
    await Promise.resolve();
    assert.deepEqual(output, []);
    run.paused = false;
    await Promise.resolve();
    assert.deepEqual(output, ["a"]);
    t.mock.timers.tick(49);
    await Promise.resolve();
    assert.deepEqual(output, ["a"]);
    t.mock.timers.tick(1);
    await Promise.resolve();
    assert.deepEqual(output, ["a", "b"]);
    t.mock.timers.tick(50);
    await script;
    assert.deepEqual(output, ["a", "b", "c"]);
});

test("closing the terminal cancels a delay both before and after its timer expires", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (const elapsed of [10, 100]) {
        const run = new Playback();
        const step = run.wait(50);
        run.paused = true;
        t.mock.timers.tick(elapsed);
        run.stop();
        await assert.rejects(step, { name: "AbortError" });
        await assert.rejects(run.wait(10), { name: "AbortError" });
    }
});

test("even a permanent match leaves ordinary terminal programs reachable", () => {
    const eggs = {
        never: { weight: 100, condition: () => false },
        always: { weight: 1, condition: () => true },
    };
    assert.equal(selectEasterEgg(eggs, () => 0.2), null);
    assert.equal(selectEasterEgg(eggs, () => 0.19), eggs.always);
    assert.equal(selectEasterEgg({ never: eggs.never }, () => 0), null);
});

test("scenarios are sampled without replacement even when names coincide", () => {
    const scenarios = {
        a: { name: "Same", weight: 1 },
        b: { name: "Same", weight: 1 },
        c: { name: "Same", weight: 1 },
    };
    const used = new Set();
    for (const id of Object.keys(scenarios)) {
        const picked = selectScenario(scenarios, used, () => 0);
        assert.equal(picked.id, id);
        used.add(picked.id);
    }
    assert.equal(selectScenario(scenarios, used), null);
});

test("paths starting with ~/ ignore the current directory", () => {
    const cwd = ["~", "projects"];
    assert.deepEqual(terminalPath(cwd, "~/.gitconfig"), ["~", ".gitconfig"]);
    assert.deepEqual(terminalPath(cwd, "dotfiles/install.sh"), ["~", "projects", "dotfiles", "install.sh"]);
});

test("Moscow time is independent of the visitor's daylight-saving transitions", () => {
    const previousTZ = process.env.TZ;
    try {
        process.env.TZ = "America/New_York";
        assert.equal(moscowTime(new Date("2026-03-08T04:30:00Z")), "07:30");
        assert.equal(moscowTime(new Date("2026-11-01T02:30:00Z")), "05:30");
        assert.equal(moscowTime(new Date("2026-03-08T21:05:00Z")), "00:05");
    } finally {
        if (previousTZ === undefined) delete process.env.TZ;
        else process.env.TZ = previousTZ;
    }
});

test('cat applies only the known head pipeline and preserves blank lines', () => {
    const input = 'first\n\nthird\nfourth';
    assert.equal(catOutput(input, '| head -3'), 'first\n\nthird');
    assert.equal(catOutput(input, '| head -0'), '');
    assert.equal(catOutput(input, '| head -9'), input);
    assert.equal(catOutput(input, ''), input);
    assert.equal(catOutput(input, '| tail -2'), input);
});
