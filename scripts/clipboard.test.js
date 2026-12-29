import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');

const address = 'mail@example.org';

function setup({ popover = true } = {}) {
    const navigator = {};
    function button(dataset) {
        const classes = new Set();
        classes.remove = classes.delete;
        return Object.assign(new EventTarget(), {
            dataset, classList: classes,
            setAttribute(key, value) { this[key] = value; },
            click() { this.dispatchEvent(new Event('click', { cancelable: true })); },
        });
    }
    const contact = button({ content: address, copyLabel: 'Copy Email', copied: 'Address copied' });
    contact.href = 'mailto:' + address;
    const discord = button({ content: 'username', copied: 'Username copied' });
    const dialog = Object.assign(new EventTarget(), {
        open: false,
        showModal() { this.open = true; },
    });
    const notice = { textContent: '' };
    if (popover) {
        notice.showPopover = () => { notice.open = true; };
        notice.hidePopover = () => { notice.open = false; };
    }
    const status = { textContent: '' };
    const content = {};
    const document = {
        querySelector: sel => ({ '#clipboard-dialog': dialog, '.copy-notice': notice })[sel],
        querySelectorAll: sel => sel === '.contact-btn' ? [contact, discord] : [],
        getElementById: id => ({ 'clipboard-content': content, 'clipboard-status': status })[id],
    };
    const window = new EventTarget();
    window.getSelection = () => ({ selectAllChildren: el => { window.selected = el.textContent; } });
    const timers = new Set();
    runInNewContext(main, {
        document, navigator, window,
        setTimeout(fn) { timers.add(fn); return fn; },
        clearTimeout(fn) { timers.delete(fn); },
    });
    return { contact, discord, dialog, status, notice, navigator, window, timers };
}

test('contacts stay available when clipboard access is missing or denied', async () => {
    const { contact, dialog, navigator, window, notice, status } = setup();
    assert.equal(contact['aria-label'], 'Copy Email');
    assert.equal(contact.role, 'button');

    const click = () => new Event('click', { cancelable: true });
    assert.equal(contact.dispatchEvent(Object.assign(click(), { ctrlKey: true })), true);
    assert.ok(!dialog.open);

    for (const clipboard of [undefined, { async writeText() { throw new Error('denied'); } }]) {
        navigator.clipboard = clipboard;
        window.selected = null;
        dialog.open = false;
        assert.equal(contact.dispatchEvent(click()), false);
        await setImmediate();
        assert.equal(dialog.open, true);
        assert.equal(window.selected, address);
        assert.equal(notice.textContent, '');
        assert.equal(status.textContent, '');
    }
});

test('successful copies announce only the latest result and never open a dialog', async () => {
    const { contact, discord, dialog, navigator, notice, status, timers } = setup();
    let written;
    navigator.clipboard = { async writeText(text) { written = text; } };
    const space = type => Object.assign(new Event(type, { cancelable: true }), { key: ' ' });
    assert.equal(contact.dispatchEvent(space('keydown')), false);
    contact.dispatchEvent(space('keyup'));
    await setImmediate();
    assert.equal(written, address);
    assert.equal(dialog.open, false);
    assert.equal(notice.open, true);
    assert.equal(notice.textContent, 'Address copied');
    assert.equal(status.textContent, notice.textContent);
    assert.ok(contact.classList.has('copy-source'));

    discord.click();
    await setImmediate();
    assert.equal(written, 'username');
    assert.equal(notice.textContent, 'Username copied');
    assert.equal(status.textContent, notice.textContent);
    assert.ok(!contact.classList.has('copy-source'));
    assert.equal(timers.size, 1);
    for (const expire of timers) expire();
    assert.ok(!discord.classList.has('copy-source'));
    assert.equal(notice.open, false);
    assert.equal(status.textContent, '');
    assert.equal(notice.textContent, '');
});

test('stale clipboard prompts cannot steal focus or restore feedback after navigation', async () => {
    const { contact, discord, dialog, navigator, notice, window, timers } = setup({ popover: false });
    const pending = Promise.withResolvers();
    navigator.clipboard = { writeText: text => text === address ? pending.promise : Promise.resolve() };
    contact.click();
    discord.click();
    pending.reject(new Error('denied'));
    await setImmediate();
    assert.equal(dialog.open, false);
    assert.equal(notice.textContent, 'Username copied');
    discord.click();
    window.dispatchEvent(new Event('pagehide'));
    await setImmediate();
    assert.equal(timers.size, 0);
    assert.equal(notice.textContent, '');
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
    runInNewContext(main, { document, window: new EventTarget() });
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
