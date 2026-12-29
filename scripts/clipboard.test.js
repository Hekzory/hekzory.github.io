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
            removeAttribute(key) { delete this[key]; },
            contains(target) { return target === this; },
            focus() { document.activeElement = this; },
            click() { this.dispatchEvent(new Event('click', { cancelable: true })); },
        });
    }
    const contact = button({ content: address, copyLabel: 'Copy Email', copied: 'Address copied' });
    contact.href = 'mailto:' + address;
    const discord = button({ content: 'username', copied: 'Username copied' });
    const close = button({});
    const panel = Object.assign(new EventTarget(), {
        hidden: true,
        querySelector: sel => sel === '.close-btn' ? close : null,
        contains: target => target === content,
    });
    const notice = { textContent: '' };
    if (popover) {
        for (const popup of [notice, panel]) {
            popup.showPopover = () => { popup.open = true; };
            popup.hidePopover = () => { popup.open = false; };
        }
    }
    const status = { textContent: '' };
    const content = button({});
    const document = Object.assign(new EventTarget(), {
        querySelector: sel => ({ '#clipboard-panel': panel, '.copy-notice': notice })[sel],
        querySelectorAll: sel => sel === '.contact-btn' ? [contact, discord] : [],
        getElementById: id => ({ 'clipboard-content': content, 'clipboard-status': status })[id],
    });
    const window = new EventTarget();
    window.getSelection = () => ({
        get isCollapsed() { return !window.selected; },
        selectAllChildren(el) { window.selected = el.textContent; },
    });
    class IntersectionObserver {
        constructor(callback) { window.intersect = callback; }
        observe(target) { window.observed = target; }
        disconnect() { window.observed = null; }
    }
    const timers = new Map();
    runInNewContext(main, {
        document, navigator, window, IntersectionObserver, requestAnimationFrame: fn => fn(),
        setTimeout(fn) {
            const id = Symbol();
            timers.set(id, fn);
            return id;
        },
        clearTimeout(id) { timers.delete(id); },
    });
    return { contact, discord, panel, content, close, status, notice, navigator, window, document, timers };
}

test('contacts stay available when clipboard access is missing or denied', async () => {
    const { contact, panel, content, close, navigator, window, notice, status, document } = setup();
    assert.equal(contact['aria-label'], 'Copy Email');
    assert.equal(contact.role, 'button');

    const click = () => new Event('click', { cancelable: true });
    assert.equal(contact.dispatchEvent(Object.assign(click(), { ctrlKey: true })), true);
    assert.ok(panel.hidden);

    for (const clipboard of [undefined, { async writeText() { throw new Error('denied'); } }]) {
        navigator.clipboard = clipboard;
        window.selected = null;
        assert.equal(contact.dispatchEvent(click()), false);
        await setImmediate();
        assert.equal(panel.open, true);
        assert.equal(panel.hidden, false);
        assert.equal(contact['aria-expanded'], 'true');
        assert.equal(document.activeElement, content);
        assert.equal(window.selected, address);
        assert.equal(notice.textContent, '');
        assert.equal(status.textContent, '');
        close.click();
        assert.equal(document.activeElement, contact);
        assert.equal(panel.open, false);
        assert.equal(contact['aria-expanded'], undefined);
    }
});

test('successful copies announce only the latest result and keep the manual panel closed', async () => {
    const { contact, discord, panel, navigator, notice, status, timers } = setup();
    let written;
    navigator.clipboard = { async writeText(text) { written = text; } };
    const space = type => Object.assign(new Event(type, { cancelable: true }), { key: ' ' });
    assert.equal(contact.dispatchEvent(space('keydown')), false);
    contact.dispatchEvent(space('keyup'));
    await setImmediate();
    assert.equal(written, address);
    assert.equal(panel.hidden, true);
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
    for (const expire of timers.values()) expire();
    assert.ok(!discord.classList.has('copy-source'));
    assert.equal(notice.open, false);
    assert.equal(status.textContent, '');
    assert.equal(notice.textContent, '');
});

test('stale clipboard prompts cannot steal focus or restore feedback after navigation', async () => {
    const { contact, discord, panel, navigator, notice, window, timers } = setup({ popover: false });
    const pending = Promise.withResolvers();
    navigator.clipboard = { writeText: text => text === address ? pending.promise : Promise.resolve() };
    contact.click();
    discord.click();
    pending.reject(new Error('denied'));
    await setImmediate();
    assert.equal(panel.hidden, true);
    assert.equal(notice.textContent, 'Username copied');
    discord.click();
    window.dispatchEvent(new Event('pagehide'));
    await setImmediate();
    assert.equal(timers.size, 0);
    assert.equal(notice.textContent, '');
});

test('a late success cannot replace the newer manual selection', async () => {
    const { contact, discord, panel, content, navigator, window, document, status, timers } = setup();
    const pending = Promise.withResolvers();
    navigator.clipboard = { writeText: text => text === address ? pending.promise : Promise.reject(new Error('denied')) };
    contact.click();
    discord.click();
    await setImmediate();
    pending.resolve();
    await setImmediate();
    assert.equal(panel.open, true);
    assert.equal(document.activeElement, content);
    assert.equal(window.selected, 'username');
    assert.equal(status.textContent, '');
    assert.equal(timers.size, 0);
    assert.ok(!contact.classList.has('copy-source'));

    window.dispatchEvent(new Event('pagehide'));
    assert.equal(panel.open, false);
    assert.equal(window.observed, null);
    assert.equal(discord['aria-expanded'], undefined);
    assert.ok(!discord.classList.has('copy-source'));
});

test('manual copy keeps a partial selection and cleans up on light dismiss or a second click', async () => {
    const { contact, discord, panel, content, window } = setup();
    contact.click();
    await setImmediate();
    window.selected = 'mail';
    content.click();
    assert.equal(window.selected, 'mail');
    window.selected = '';
    content.click();
    assert.equal(window.selected, address);

    panel.dispatchEvent(Object.assign(new Event('toggle'), { newState: 'closed' }));
    assert.ok(panel.hidden);
    assert.ok(!contact.classList.has('copy-source'));
    discord.click();
    await setImmediate();
    assert.equal(window.selected, 'username');
    discord.click();
    await setImmediate();
    assert.ok(panel.hidden);
    assert.ok(!discord.classList.has('copy-source'));
});

test('scrolling the active contact off screen dismisses only its own manual panel', async () => {
    const { contact, discord, panel, window } = setup();
    contact.click();
    await setImmediate();
    assert.equal(window.observed, contact);
    discord.click();
    await setImmediate();
    assert.equal(window.observed, discord);
    window.intersect([{ target: contact, isIntersecting: false }]);
    assert.equal(panel.hidden, false);
    window.intersect([{ target: discord, isIntersecting: false }]);
    assert.ok(panel.hidden);
    assert.equal(window.observed, null);
});

test('without the Popover API, Escape returns focus and outside clicks dismiss the panel', async () => {
    const { contact, discord, panel, document, window } = setup({ popover: false });
    contact.click();
    await setImmediate();
    assert.equal(panel.hidden, false);
    assert.equal(window.selected, address);
    document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    assert.ok(panel.hidden);
    assert.equal(document.activeElement, contact);

    discord.click();
    await setImmediate();
    assert.equal(panel.hidden, false);
    document.dispatchEvent(new Event('click'));
    assert.ok(panel.hidden);
    assert.ok(!discord.classList.has('copy-source'));
});
