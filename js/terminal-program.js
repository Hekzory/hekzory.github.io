/**
 * Weighted random selection — shared by scenario & easter egg pickers.
 * Accepts an array of objects with a `weight` property.
 * Returns null for empty arrays.
 */
function weightedRandom(items, random = Math.random) {
    if (items.length === 0) return null;
    const total = items.reduce((s, i) => s + i.weight, 0);
    let r = random() * total;
    for (const item of items) {
        r -= item.weight;
        if (r <= 0) return item;
    }
    return items[0];
}

// A visit, time or timezone can match on every open. Keep ordinary programs
// reachable by giving all eligible Easter eggs together a 20% chance.
export function selectEasterEgg(eggs, random = Math.random) {
    if (random() >= 0.2) return null;
    return weightedRandom(Object.values(eggs).filter(egg => egg.condition()), random);
}

// Display names can change or coincide, object keys identify the scenarios.
export function selectScenario(scenarios, used, random = Math.random) {
    const available = Object.entries(scenarios)
        .filter(([id]) => !used.has(id))
        .map(([id, scenario]) => ({ ...scenario, id }));
    return weightedRandom(available, random);
}

export function terminalPath(cwd, path) {
    const parts = path.split('/');
    return parts[0] === '~' ? parts : [...cwd, ...parts];
}

export function moscowTime(date = new Date()) {
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Moscow' });
}

export function catOutput(content, suffix) {
    const head = /^\| head -(\d+)$/.exec(suffix);
    return head ? content.split('\n').slice(0, Number(head[1])).join('\n') : content;
}
