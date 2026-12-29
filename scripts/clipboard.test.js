import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');

test('contacts stay available when clipboard access is missing or denied', async () => {
    const navigator = {};
    const address = 'mail@example.org';
    const contact = Object.assign(new EventTarget(), {
        href: 'mailto:' + address,
        dataset: { content: address, copyLabel: 'Copy Email' },
        setAttribute(key, value) { this[key] = value; },
        click() { this.dispatchEvent(new Event('click', { cancelable: true })); },
    });
    const dialog = Object.assign(new EventTarget(), {
        querySelector: () => new EventTarget(),
        showModal() { this.open = true; },
    });
    const status = { dataset: { copied: 'Copied', manual: 'Copy manually' } };
    const content = { focus() {} };
    let selected;
    const document = {
        querySelector: sel => sel === '#clipboard-dialog' ? dialog : null,
        querySelectorAll: sel => sel === '.contact-btn' ? [contact] : [],
        getElementById: id => ({ 'clipboard-content': content, 'clipboard-status': status })[id],
    };
    const window = { getSelection: () => ({ selectAllChildren: el => { selected = el.textContent; } }) };
    runInNewContext(main, { document, navigator, window, setTimeout() {} });
    assert.equal(contact['aria-label'], 'Copy Email');
    assert.equal(contact.role, 'button');

    const click = () => new Event('click', { cancelable: true });
    assert.equal(contact.dispatchEvent(Object.assign(click(), { ctrlKey: true })), true);
    assert.ok(!dialog.open);

    for (const clipboard of [undefined, { async writeText() { throw new Error('denied'); } }]) {
        navigator.clipboard = clipboard;
        selected = null;
        dialog.open = false;
        assert.equal(contact.dispatchEvent(click()), false);
        await setImmediate();
        assert.equal(dialog.open, true);
        assert.equal(status.textContent, 'Copy manually');
        assert.equal(selected, address);
    }

    let written;
    navigator.clipboard = { async writeText(text) { written = text; } };
    dialog.open = false;
    const space = type => Object.assign(new Event(type, { cancelable: true }), { key: ' ' });
    assert.equal(contact.dispatchEvent(space('keydown')), false);
    contact.dispatchEvent(space('keyup'));
    assert.equal(dialog.open, false);
    await setImmediate();
    assert.equal(written, address);
    assert.equal(dialog.open, true);
    assert.equal(status.textContent, 'Copied');
});

test('fallback light dismiss requires both ends of the gesture outside the card', () => {
    const dialog = Object.assign(new EventTarget(), {
        open: true,
        getBoundingClientRect: () => ({ left: 20, top: 20, right: 200, bottom: 200 }),
        close() { this.open = false; },
    });
    const document = {
        querySelector: sel => sel === '#clipboard-dialog' ? dialog : null,
        querySelectorAll: () => [],
        getElementById: () => null,
    };
    runInNewContext(main, { document });
    const send = (type, x) => dialog.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: 50 }));
    for (const [start, end] of [[100, 250], [10, 30], [30, 30]]) {
        send('pointerdown', start);
        send('click', end);
        assert.equal(dialog.open, true);
    }
    send('pointerdown', 10);
    send('click', 10);
    assert.equal(dialog.open, false);
});
