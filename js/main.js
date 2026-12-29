(function () {
    'use strict';

    const $ = document.querySelector.bind(document);

    // --- Clock Functionality ---
    const clockModule = $('.clock');
    if (clockModule) {
        const clockEl = document.createElement('time');
        clockEl.id = 'clock';
        clockEl.className = 'label';

        function updateClock() {
            const now = new Date();
            const hours = String(now.getHours()).padStart(2, '0');
            const minutes = String(now.getMinutes()).padStart(2, '0');
            const timeString = `${hours}:${minutes}`;
            if (clockEl.dateTime === timeString) return;
            clockEl.dateTime = timeString;
            clockEl.textContent = timeString;
            clockEl.classList.add('clock-tick');
        }

        updateClock();
        clockModule.append(clockEl);
        clockModule.hidden = false;
        clockEl.addEventListener('animationend', () => clockEl.classList.remove('clock-tick'));

        // Sync the first tick to a minute boundary.
        setTimeout(() => {
            updateClock();
            setInterval(updateClock, 60000);
        }, 60000 - (Date.now() % 60000));
    }

    // --- Uptime Functionality ---
    function updateUptime() {
        const uptimeEl = document.getElementById('uptime-value');
        if (!uptimeEl) return;

        const birthDate = new Date('2003-09-11T00:00:00');
        const now = new Date();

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

    // Age is shown as y/m/d, so it only changes at midnight. Sync one tick to the
    // next local midnight, then refresh once per day — no per-minute wakeups.
    updateUptime();
    (function scheduleUptime() {
        const now = new Date();
        const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        setTimeout(() => {
            updateUptime();
            scheduleUptime();
        }, nextMidnight - now);
    })();

    // --- Clipboard Dialog ---
    class ClipboardDialog {
        constructor() {
            this.$dialog = $('#clipboard-dialog');
            if (!this.$dialog) return;

            this.$content = document.getElementById('clipboard-content');
            this.$status = document.getElementById('clipboard-status');
            this.$closeBtn = this.$dialog.querySelector('.close-btn');
            this.setupEvents();
        }

        setupEvents() {
            this.$closeBtn.addEventListener('click', () => this.close());
            this.$dialog.addEventListener('click', (e) => {
                if (e.target === this.$dialog) this.close();
            });
            // Escape is handled natively by <dialog> showModal().
            // Until this module runs, mailto links and selectable text work on their own.
            for (const btn of document.querySelectorAll('.contact-btn')) {
                const { content, copyLabel } = btn.dataset;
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
                    this.copyToClipboard(content);
                });
                btn.hidden = false;
            }
            for (const fallback of document.querySelectorAll('.contact-fallback')) fallback.remove();
        }

        async copyToClipboard(text) {
            const { copied, manual } = this.$status.dataset;
            try {
                await navigator.clipboard.writeText(text);
            } catch {
                this.open(text, manual);
                this.$content.focus();
                window.getSelection()?.selectAllChildren(this.$content);
                return;
            }
            this.open(text, copied);
        }

        open(text, status) {
            this.$status.textContent = status;
            this.$content.textContent = text;
            if (!this.$dialog.open) {
                this.$dialog.showModal();
            }
        }

        // Native close() drops [open]; CSS (@starting-style + transition-behavior:
        // allow-discrete) animates the fade-out, so no JS timer is needed.
        close() {
            this.$dialog.close();
        }
    }

    new ClipboardDialog();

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
        const store = (lang) => {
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

        function suggest() {
            let stored = null;
            try { stored = localStorage.getItem(KEY); } catch (_) { /* private mode */ }
            // Only the manifest launch URL follows the saved language. Consume
            // its marker so sharing the resulting URL preserves this page.
            if (location.pathname === '/' && location.search === '?launch=shortcut') {
                if (stored === 'ru') {
                    location.replace('/ru/' + location.hash);
                    return;
                }
                history.replaceState(history.state, '', '/' + location.hash);
            }
            if (stored) return; // user already chose — never nag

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
        terminalToggleTile.addEventListener('click', async () => {
            if (reload) return location.reload();

            if (!openTerminal) {
                try {
                    const { initTerminal } = await loadTerminal();
                    openTerminal ??= initTerminal(system);
                } catch {
                    // A missing chunk after a deploy may require fresh HTML.
                    // Offer a reload without discarding the page automatically.
                    reload = true;
                    terminalToggleTile.querySelector('span').textContent = terminalToggleTile.dataset.reload;
                    return;
                }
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
        articleBody.addEventListener('dblclick', (e) => {
            const code = e.target.closest('code');
            if (!code) return;
            const range = document.createRange();
            range.selectNodeContents(code);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
        });
    }

})();
