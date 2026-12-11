import assert from "node:assert/strict";
import { test } from "node:test";
import { selectEasterEgg, selectScenario, terminalPath } from "../js/terminal-program.js";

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
