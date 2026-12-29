function group(type, path) {
    if (type === 'navigation') return 'document';
    if (/\/terminal(?:-[\w-]+)?\.(?:css|js)$/.test(path)) return 'terminal';
    if (path.endsWith('.woff2')) return 'font';
    if (/\/profile-\d+\.(?:avif|webp)$/.test(path)) return 'photo';
    if (path.endsWith('.css')) return 'styles';
    if (path.endsWith('.js')) return 'JavaScript';
    return 'other';
}

const size = (bytes) => bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KiB`;

// Use completed, same-origin timings already in this document's buffer.
// encodedBodySize includes cached bodies and excludes response headers.
export function pageWeight(timing, origin) {
    const groups = new Map();
    const cached = [];
    const all = [];
    for (const type of ['navigation', 'resource']) {
        for (const entry of timing.getEntriesByType?.(type) ?? []) {
            const url = new URL(entry.name);
            if (url.origin !== origin) continue;
            const key = group(type, url.pathname);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(entry);
            all.push(entry);
            if (entry.deliveryType === 'cache' ||
                (entry.transferSize === 0 && entry.decodedBodySize > 0)) {
                cached.push(entry);
            }
        }
    }

    if (!all.length) return 'Page sizes unavailable';
    const lines = ['Encoded response bodies (same origin)'];
    for (const [label, entries] of [...groups, ['total', all], ['of which cached', cached]]) {
        const known = entries.filter(entry => entry.encodedBodySize > 0);
        const bytes = known.reduce((n, entry) => n + entry.encodedBodySize, 0);
        const missing = entries.length - known.length;
        const note = missing ? ` (${missing} zero or unavailable)` : '';
        lines.push(`${label}  ${size(bytes)}${note}`);
    }
    return lines.join('\n');
}
