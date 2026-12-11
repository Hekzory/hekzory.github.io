import assert from "node:assert/strict";
import { test } from "node:test";
import { selectEasterEgg } from "../js/terminal-program.js";

test("even a permanent match leaves ordinary terminal programs reachable", () => {
    const eggs = {
        never: { weight: 100, condition: () => false },
        always: { weight: 1, condition: () => true },
    };
    assert.equal(selectEasterEgg(eggs, () => 0.2), null);
    assert.equal(selectEasterEgg(eggs, () => 0.19), eggs.always);
    assert.equal(selectEasterEgg({ never: eggs.never }, () => 0), null);
});
