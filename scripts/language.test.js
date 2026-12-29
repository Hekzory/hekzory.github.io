import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');

test('language suggestions respect activation, history restore and other tabs', () => {
    let stored;
    const banners = new Set();
    const window = new EventTarget();
    const switcher = Object.assign(new EventTarget(), { dataset: { banner: 'Читать по-русски', altHref: '/ru/' } });
    const document = Object.assign(new EventTarget(), {
        prerendering: true,
        documentElement: { lang: 'en' },
        getElementById: id => id === 'lang-switch' ? switcher : null,
        querySelector: sel => sel === '.lang-banner' ? [...banners][0] : null,
        createElement: () => Object.assign(new EventTarget(), {
            setAttribute() {}, append() {}, remove() { banners.delete(this); },
        }),
        body: { insertBefore(el) { banners.add(el); } },
    });
    runInNewContext(main, {
        window, document, location: { pathname: '/' }, navigator: { languages: ['ru-RU'] },
        localStorage: { getItem: () => stored },
    });
    const show = () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    const change = () => window.dispatchEvent(Object.assign(new Event('storage'), { key: 'lang' }));
    change();
    assert.equal(banners.size, 0);
    document.prerendering = false;
    document.dispatchEvent(new Event('prerenderingchange'));
    show();
    assert.equal(banners.size, 1);
    stored = 'ru';
    show();
    assert.equal(banners.size, 0);
    stored = null;
    change();
    assert.equal(banners.size, 1);
    stored = 'en';
    change();
    assert.equal(banners.size, 0);
});
