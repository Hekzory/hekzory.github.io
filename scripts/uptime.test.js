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
            Date, setTimeout, clearTimeout, window: new EventTarget(),
            document: Object.assign(new EventTarget(), { querySelector: () => null, getElementById: id => id === 'uptime-value' ? uptime : null }),
        });
        t.mock.timers.tick(1000);
        assert.equal(uptime.textContent, before);
        t.mock.timers.tick(hours * 3600000 - 1);
        assert.equal(uptime.textContent, before);
        t.mock.timers.tick(1);
        assert.equal(uptime.textContent, after);
    });
}

test('restoring a page resyncs one timer per widget, even after a hidden midnight', t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-10T23:59:57') });
    const pending = new Map();
    const window = new EventTarget();
    const uptime = { parentElement: {} };
    const time = Object.assign(new EventTarget(), { classList: { add() {} } });
    const clock = { append() {} };
    const document = Object.assign(new EventTarget(), {
        querySelector: sel => sel === '.clock' ? clock : null,
        getElementById: id => id === 'uptime-value' ? uptime : null,
        createElement: () => time,
    });
    runInNewContext(main, {
        document, window, Date,
        setTimeout(fn, ms) {
            const id = Symbol();
            pending.set(id, ms);
            return id;
        },
        clearTimeout(id) { pending.delete(id); },
    });
    assert.equal(time.textContent, '23:59');
    assert.deepEqual([...pending.values()], [3000, 3000]);
    document.hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(pending.size, 0);

    t.mock.timers.tick(70000);
    document.hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    assert.equal(time.textContent, '00:01');
    assert.equal(uptime.textContent, '23y 0m 0d');
    assert.equal(pending.size, 2);
    assert.ok([...pending.values()].includes(53000));
});
