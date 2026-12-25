import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');

for (const [name, zone, start, hours, before, after] of [
    ['spring', 'America/New_York', '2026-03-07T23:59:59-05:00', 23, '22y 5m 25d', '22y 5m 26d'],
    ['autumn', 'America/New_York', '2026-10-31T23:59:59-04:00', 25, '23y 1m 21d', '23y 1m 22d'],
    ['ordinary', 'Europe/Moscow', '2026-10-31T23:59:59+03:00', 24, '23y 1m 21d', '23y 1m 22d'],
]) {
    test(`uptime follows the next local midnight: ${name}`, t => {
        const previous = process.env.TZ;
        process.env.TZ = zone;
        t.after(() => {
            if (previous === undefined) delete process.env.TZ;
            else process.env.TZ = previous;
        });
        t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse(start) });
        const uptime = { parentElement: {} };
        runInNewContext(main, {
            Date, setTimeout, setInterval,
            document: { querySelector: () => null, getElementById: id => id === 'uptime-value' ? uptime : null },
        });
        t.mock.timers.tick(1000);
        assert.equal(uptime.textContent, before);
        t.mock.timers.tick(hours * 3600000 - 1);
        assert.equal(uptime.textContent, before);
        t.mock.timers.tick(1);
        assert.equal(uptime.textContent, after);
    });
}
