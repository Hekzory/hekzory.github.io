import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');

function setup(clipboard) {
    let selection;
    const snippets = ['run --system\n  <output> & errors\n', 'another example'].map(textContent => {
        const code = { textContent, parentElement: { prepend({ children }) { [code.status, code.button] = children; } } };
        return code;
    });
    const article = Object.assign(new EventTarget(), {
        dataset: { copy: 'Копировать', copied: 'Готово', manual: 'Вручную' },
        querySelectorAll: selector => selector === 'pre > code' ? snippets : [],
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
    const navigator = { clipboard };
    runInNewContext(main, { document, window, navigator, clearTimeout, setTimeout() {} });
    return { article, snippets, navigator, selection: () => selection, clearSelection: () => { selection = null; } };
}

test('article copy preserves verbatim code and selects only that snippet on denial', async () => {
    const writes = [];
    const { article, snippets: [sample], navigator, selection, clearSelection } = setup({ async writeText(text) { writes.push(text); } });
    const { button, status } = sample;
    assert.equal(button.textContent, article.dataset.copy);
    assert.equal(status.role, 'status');
    assert.deepEqual(writes, []);

    button.dispatchEvent(new Event('click'));
    await setImmediate();
    assert.deepEqual(writes, [sample.textContent]);
    assert.equal(status.textContent, article.dataset.copied);
    assert.equal(selection(), undefined);

    for (const clipboard of [undefined, { async writeText() { throw new Error('denied'); } }]) {
        navigator.clipboard = clipboard;
        clearSelection();
        button.dispatchEvent(new Event('click'));
        await setImmediate();
        assert.equal(status.textContent, article.dataset.manual);
        assert.equal(selection(), sample);
    }
});

test('only the latest article copy can select a snippet or announce its result', async t => {
    for (const same of [false, true]) {
        for (const firstFinishesLast of [true, false]) {
            for (const rejectFirst of [true, false]) {
                await t.test(`same=${same}, older finishes last=${firstFinishesLast}, older denied=${rejectFirst}`, async () => {
                    const requests = [Promise.withResolvers(), Promise.withResolvers()];
                    let i = 0;
                    const { article, snippets, selection } = setup({ writeText: () => requests[i++].promise });
                    const first = snippets[0], latest = snippets[same ? 0 : 1];
                    first.button.dispatchEvent(new Event('click'));
                    latest.button.dispatchEvent(new Event('click'));
                    for (const index of firstFinishesLast ? [1, 0] : [0, 1]) {
                        const denied = index === 0 ? rejectFirst : !rejectFirst;
                        if (denied) requests[index].reject(new Error('denied'));
                        else requests[index].resolve();
                        await setImmediate();
                        if (index === 0 && !firstFinishesLast) {
                            assert.equal(selection(), undefined);
                            assert.equal(first.status.textContent, '');
                        }
                    }
                    assert.equal(selection(), rejectFirst ? undefined : latest);
                    assert.equal(latest.status.textContent, rejectFirst ? article.dataset.copied : article.dataset.manual);
                    if (!same) assert.equal(first.status.textContent, '');
                });
            }
        }
    }
});
