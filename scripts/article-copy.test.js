import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');

test('article copy preserves verbatim code and selects only that snippet on denial', async () => {
    let status, button, selection;
    const sample = {
        textContent: 'run --system\n  <output> & errors\n',
        parentElement: { prepend(actions) { [status, button] = actions.children; } },
    };
    const article = Object.assign(new EventTarget(), {
        dataset: { copy: 'Копировать', copied: 'Готово', manual: 'Вручную' },
        querySelectorAll: selector => selector === 'pre > code' ? [sample] : [],
    });
    const document = {
        getElementById: () => null,
        querySelector: selector => selector === '.article-content' ? article : null,
        createElement: () => Object.assign(new EventTarget(), {
            append(...children) { this.children = children; },
            setAttribute(key, value) { this[key] = value; },
        }),
    };
    const window = { getSelection: () => ({ selectAllChildren(node) { selection = node; } }) };
    const writes = [];
    const navigator = { clipboard: { async writeText(text) { writes.push(text); } } };
    runInNewContext(main, { document, window, navigator, clearTimeout, setTimeout() {} });
    assert.equal(button.textContent, article.dataset.copy);
    assert.equal(status.role, 'status');
    assert.deepEqual(writes, []);

    button.dispatchEvent(new Event('click'));
    await setImmediate();
    assert.deepEqual(writes, [sample.textContent]);
    assert.equal(status.textContent, article.dataset.copied);
    assert.equal(selection, undefined);

    for (const clipboard of [undefined, { async writeText() { throw new Error('denied'); } }]) {
        navigator.clipboard = clipboard;
        selection = null;
        button.dispatchEvent(new Event('click'));
        await setImmediate();
        assert.equal(status.textContent, article.dataset.manual);
        assert.equal(selection, sample);
    }
});
