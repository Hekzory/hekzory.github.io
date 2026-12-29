(function () {
    'use strict';

    const $ = document.querySelector.bind(document);

    // Resync on return from a background tab or the back/forward cache.
    // One timeout per visible widget, always aligned to its next local boundary.
    function schedule(update, nextDelay) {
        let timer;
        function sync() {
            clearTimeout(timer);
            if (document.hidden) return;
            const now = new Date();
            update(now);
            timer = setTimeout(sync, nextDelay(now));
        }
        document.addEventListener('visibilitychange', sync);
        window.addEventListener('pageshow', e => { if (e.persisted) sync(); });
        sync();
    }

    const clockModule = $('.clock');
    if (clockModule) {
        const clockEl = document.createElement('time');
        clockEl.id = 'clock';
        clockEl.className = 'label';
        clockModule.append(clockEl);
        clockEl.addEventListener('animationend', () => clockEl.classList.remove('clock-tick'));

        schedule(now => {
            const time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
            if (clockEl.dateTime === time) return;
            clockEl.dateTime = time;
            clockEl.textContent = time;
            clockEl.classList.add('clock-tick');
            clockModule.hidden = false;
        }, now => 60000 - (now % 60000));
    }

    const uptimeEl = document.getElementById('uptime-value');
    if (uptimeEl) {
        // Recompute local midnight every day, including 23/25-hour DST days.
        schedule(updateUptime, now => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now);
    }

    function updateUptime(now) {
        const birthDate = new Date('2003-09-11T00:00:00');
        let years = now.getFullYear() - birthDate.getFullYear();
        let months = now.getMonth() - birthDate.getMonth();
        let days = now.getDate() - birthDate.getDate();

        if (days < 0) {
            months--;
            const prevMonth = new Date(now.getFullYear(), now.getMonth(), 0);
            days += prevMonth.getDate();
        }

        if (months < 0) {
            years--;
            months += 12;
        }

        uptimeEl.textContent = `${years}y ${months}m ${days}d`;
        uptimeEl.parentElement.hidden = false;
    }

    // --- Contact copy feedback ---
    class ContactClipboard {
        request = 0;

        constructor() {
            this.$panel = $('#clipboard-panel');
            if (!this.$panel) return;

            this.$content = document.getElementById('clipboard-content');
            this.$status = document.getElementById('clipboard-status');
            this.$notice = $('.copy-notice');
            window.addEventListener('pagehide', () => {
                this.request++;
                this.hideFeedback();
            });
            this.setupEvents();
        }

        setupEvents() {
            const panel = this.$panel;
            const close = () => {
                const source = this.source;
                this.hideFeedback();
                source?.focus({ preventScroll: true });
            };
            panel.querySelector('.close-btn').addEventListener('click', close);
            // A click on selected text can collapse it after the click event.
            // Re-select on the next frame, preserving any partial drag selection.
            this.$content.addEventListener('click', () => requestAnimationFrame(() => {
                const selection = window.getSelection();
                if (!panel.hidden && selection?.isCollapsed) selection.selectAllChildren(this.$content);
            }));
            if (panel.showPopover) {
                // Native light dismiss can precede the very click that closed it.
                // Keep the source until toggle so a second click won't reopen it.
                panel.addEventListener('toggle', e => {
                    if (e.newState === 'closed' && !panel.hidden) this.hideFeedback();
                });
            } else {
                document.addEventListener('keydown', e => {
                    if (!panel.hidden && e.key === 'Escape') close();
                });
                document.addEventListener('click', e => {
                    if (!panel.hidden && !panel.contains(e.target) && !this.source.contains(e.target)) {
                        this.hideFeedback();
                    }
                });
            }

            // Until this module runs, mailto links and selectable text work on their own.
            for (const btn of document.querySelectorAll('.contact-btn')) {
                const { copyLabel } = btn.dataset;
                if (copyLabel) {
                    // Mail links now act as copy buttons. Enter already activates
                    // a link, but Space would otherwise just scroll the page.
                    btn.setAttribute('aria-label', copyLabel);
                    btn.setAttribute('role', 'button');
                    btn.addEventListener('keydown', (e) => {
                        if (e.key === ' ') e.preventDefault();
                    });
                    btn.addEventListener('keyup', (e) => {
                        if (e.key === ' ') btn.click();
                    });
                }
                btn.addEventListener('click', (e) => {
                    if (btn.href && (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return;
                    e.preventDefault();
                    if (btn === this.source && !panel.hidden) close();
                    else this.copyToClipboard(btn);
                });
                btn.hidden = false;
            }
            for (const fallback of document.querySelectorAll('.contact-fallback')) fallback.remove();
        }

        hideFeedback() {
            if (!this.source) return;
            if (!this.$panel.hidden) {
                this.observer.disconnect();
                this.$panel.hidePopover?.();
                this.$panel.hidden = true;
                this.source.removeAttribute('aria-expanded');
            } else {
                clearTimeout(this.timer);
                this.$notice.hidePopover?.();
                this.$notice.textContent = this.$status.textContent = '';
            }
            this.source.classList.remove('copy-source');
            this.source = null;
        }

        async copyToClipboard(btn) {
            const { content, copied } = btn.dataset;
            const request = ++this.request;
            this.hideFeedback();
            let manual = false;
            try {
                await navigator.clipboard.writeText(content);
            } catch {
                manual = true;
            }
            // An older permission prompt must not take focus after a later click.
            if (request !== this.request) return;
            this.source = btn;
            btn.classList.add('copy-source');

            if (manual) {
                btn.setAttribute('aria-expanded', 'true');
                this.$content.textContent = content;
                this.$panel.hidden = false;
                this.$panel.showPopover?.({ source: btn });
                // Scrolling the root can leave part of a popover on screen.
                this.observer ??= new IntersectionObserver(entries => {
                    for (const entry of entries) {
                        if (!entry.isIntersecting && entry.target === this.source && !this.$panel.hidden) {
                            this.hideFeedback();
                        }
                    }
                });
                this.observer.observe(btn);
                this.$content.focus({ preventScroll: true });
                window.getSelection()?.selectAllChildren(this.$content);
                return;
            }

            // Keep the live region mounted even when the visual popover is closed.
            this.$status.textContent = this.$notice.textContent = copied;
            this.$notice.showPopover?.();
            this.timer = setTimeout(() => this.hideFeedback(), 2350);
        }
    }

    new ContactClipboard();

    // --- Language preference: persist switcher choice + suggest a better match ---
    // Remember an explicit choice and, on a first visit whose browser language
    // doesn't match this page, surface a dismissible suggestion banner.
    (() => {
        const sw = document.getElementById('lang-switch');
        if (!sw) return;

        const KEY = 'lang';
        const SUPPORTED = ['en', 'ru'];
        const curLang = document.documentElement.lang === 'ru' ? 'ru' : 'en';
        const otherLang = curLang === 'en' ? 'ru' : 'en';
        let choice;
        const store = (lang) => {
            choice = lang;
            try { localStorage.setItem(KEY, lang); } catch (_) { /* private mode */ }
        };

        // Remember an explicit switcher click for future visits + banner logic.
        sw.addEventListener('click', (e) => {
            const link = e.target.closest('.lang-link');
            if (link) store(link.getAttribute('lang'));
        });

        // The banner decision waits for the page to be shown. Speculation rules
        // prerender a hovered EN/RU link, and a prerendered page runs this
        // script right away: before the click that stores the choice, it saw no
        // choice yet and put up "Read in English" on the very page the visitor
        // was switching to. Reading the choice at activation sees that click.
        if (document.prerendering) {
            document.addEventListener('prerenderingchange', suggest, { once: true });
        } else {
            suggest();
        }

        window.addEventListener('pageshow', e => { if (e.persisted) suggest(); });
        window.addEventListener('storage', e => {
            if (e.key === KEY || e.key === null) suggest();
        });

        function suggest() {
            if (document.prerendering) return;
            try { choice = localStorage.getItem(KEY); } catch (_) { /* use in-page choice */ }
            // Only the manifest launch URL follows the saved language. Consume
            // its marker so sharing the resulting URL preserves this page.
            if (location.pathname === '/' && location.search === '?launch=shortcut') {
                if (choice === 'ru') {
                    location.replace('/ru/' + location.hash);
                    return;
                }
                history.replaceState(history.state, '', '/' + location.hash);
            }
            const existing = $('.lang-banner');
            if (choice) {
                existing?.remove();
                return;
            }
            if (existing) return;

            const navs = navigator.languages || [navigator.language || ''];
            let preferred = null;
            for (const l of navs) {
                const base = (l || '').toLowerCase().split('-')[0];
                if (SUPPORTED.includes(base)) { preferred = base; break; }
            }
            if (!preferred || preferred === curLang) return;

            const altHref = sw.dataset.altHref;
            const text = sw.dataset.banner;
            if (!altHref || !text) return;

            const banner = document.createElement('aside');
            banner.className = 'lang-banner';
            banner.setAttribute('aria-labelledby', 'lang-suggestion');

            const link = document.createElement('a');
            link.id = 'lang-suggestion';
            link.lang = otherLang;
            link.hreflang = otherLang;
            link.href = altHref;
            link.textContent = text;
            link.addEventListener('click', () => store(otherLang));

            const dismiss = document.createElement('button');
            dismiss.type = 'button';
            dismiss.className = 'lang-banner-dismiss';
            dismiss.textContent = '×';
            dismiss.setAttribute('aria-label', sw.dataset.dismiss || 'Dismiss');
            dismiss.addEventListener('click', () => { store(curLang); banner.remove(); });

            banner.append(link, dismiss);
            const bar = document.querySelector('.waybar');
            if (bar) bar.insertAdjacentElement('afterend', banner);
            else document.body.insertBefore(banner, document.body.firstChild);
        }
    })();

    // --- Terminal (lazy-loaded on first interaction; index page only) ---
    // Terminal code is ~900 lines of scenarios/easter-eggs/Terminal class that
    // most visitors never touch. The chunk is fetched on hover/focus of the
    // toggle tile (warm-up, so activation feels instant) or on activation
    // itself. Phones never pay for it: CSS hides the tiles at <=768px, so they
    // can't be interacted with. Resume/404 pages don't have the tile at all.
    const terminalToggleTile = document.getElementById('terminal-toggle-tile');

    if (terminalToggleTile) {
        const system = {
            email: $('[data-brand="email"]').dataset.content,
            os: document.getElementById('sys-os').textContent,
            host: 'cachyos',
            kernel: document.getElementById('sys-kernel').textContent,
            user: 'oleg',
        };
        // A warm-up may fail offline. Let activation try the import again.
        const loadTerminal = () => import('./terminal.js');
        const warmUp = () => loadTerminal().catch(() => {});
        terminalToggleTile.addEventListener('pointerenter', warmUp, { once: true });
        terminalToggleTile.addEventListener('focus', warmUp, { once: true });

        let openTerminal;
        let reload = false;
        let loading = false;
        const label = terminalToggleTile.querySelector('span');
        const openLabel = label.textContent;
        terminalToggleTile.addEventListener('click', async () => {
            if (reload) return location.reload();
            if (openTerminal) return openTerminal();
            if (loading) return;

            // Cancel the intent, not the import. A later click can still use
            // the cached chunk, without the first request stealing focus.
            const request = new AbortController();
            const { signal } = request;
            const cancel = () => request.abort();
            loading = true;
            terminalToggleTile.setAttribute('aria-busy', 'true');
            label.textContent = terminalToggleTile.dataset.loading;
            signal.addEventListener('abort', () => {
                loading = false;
                label.textContent = reload ? terminalToggleTile.dataset.reload : openLabel;
                terminalToggleTile.removeAttribute('aria-busy');
            }, { once: true });
            const leave = (e) => { if (!terminalToggleTile.contains(e.target)) cancel(); };
            document.addEventListener('focusin', leave, { signal });
            document.addEventListener('pointerdown', leave, { signal });
            window.addEventListener('pagehide', cancel, { signal });
            matchMedia('(max-width: 768px)').addEventListener('change', cancel, { signal });
            if ('CloseWatcher' in window) {
                new CloseWatcher({ signal }).onclose = cancel;
            } else {
                document.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape') cancel();
                }, { signal });
            }

            try {
                const { initTerminal } = await loadTerminal();
                if (signal.aborted) return;
                openTerminal = initTerminal(system);
            } catch {
                // Only offer a reload for an active request.
                if (!signal.aborted) reload = true;
                return;
            } finally {
                cancel();
            }
            openTerminal();
        });
        terminalToggleTile.classList.remove('hidden');
    }

    // --- Article code: double-click selects the whole <code> ---
    // Browsers segment double-click selection by "word", which mangles tokens
    // like --compile-bytecode (breaks at the hyphen) and can grab surrounding
    // spaces in prose. CSS can't retarget that granularity (only user-select:
    // all, which selects on a single click). So on a real double-click inside a
    // code span, select exactly its contents — a clean copy of the flag, env
    // var, or verbatim error line. Article-post pages only (others lack it).
    const articleBody = $('.article-content');
    if (articleBody) {
        const selectCode = code => window.getSelection()?.selectAllChildren(code);
        articleBody.addEventListener('dblclick', (e) => {
            const code = e.target.closest('code');
            if (code) selectCode(code);
        });

        // Keep controls outside the snippet so neither manual nor programmatic
        // copying picks up labels. Table alternatives stay individually selectable.
        const { copy, copied, manual } = articleBody.dataset;
        for (const code of articleBody.querySelectorAll('pre > code')) {
            const actions = document.createElement('span');
            actions.className = 'code-actions';
            const status = document.createElement('span');
            status.setAttribute('role', 'status');
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = copy;
            actions.append(status, button);
            code.parentElement.prepend(actions);

            let reset;
            button.addEventListener('click', async () => {
                clearTimeout(reset);
                status.textContent = '';
                try {
                    await navigator.clipboard.writeText(code.textContent);
                    status.textContent = copied;
                } catch {
                    selectCode(code);
                    status.textContent = manual;
                }
                reset = setTimeout(() => { status.textContent = ''; }, 5000);
            });
        }
    }

    const print = $('.resume-print');
    if (print && typeof window.print === 'function') {
        print.addEventListener('click', () => window.print());
        print.hidden = false;
    }

})();
