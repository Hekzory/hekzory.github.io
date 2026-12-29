import { esc } from "./post-data.js";

export const resumeContacts = ["github", "telegram", "email"];

// An icon marks a contact displayed on the home page. ORCID is only
// in sameAs. The printable profile has a shorter, differently ordered row.
export function profileContacts({ contacts }, email, t, resume) {
    const brands = resume ? resumeContacts :
        Object.keys(contacts).filter((key) => contacts[key].icon);
    return brands.map((brand) => {
        const contact = contacts[brand];
        const label = esc(contact.label);
        const attrs = `title="${label}" data-brand="${esc(brand)}"`;
        const content = `<svg class="conn-icon" aria-hidden="true"><use href="#i-${esc(contact.icon)}"></use></svg>` +
            `<span class="conn-label">${label}</span>`;
        if (contact.url) {
            const url = esc(contact.url);
            const print = resume ? ` data-print="${url.replace(/^https:\/\//, "")}"` : "";
            return `<a href="${url}" class="connection-item" target="_blank" rel="me noopener" ${attrs}${print}>${content}</a>`;
        }
        const copy = esc(t("ui.copy_" + brand));
        const copied = esc(t(contact.username ? "ui.copied_username" : "ui.copied_address"));
        if (contact.username) {
            const name = esc(contact.username);
            return `<button type="button" class="connection-item contact-btn" ${attrs} data-copied="${copied}" data-content="${name}" aria-label="${copy}" hidden>${content}</button>` +
                `<span class="connection-item contact-fallback" data-brand="${esc(brand)}"><span class="conn-label">${label}: ${name}</span></span>`;
        }
        const address = brand === "email" ? email : contact.address;
        if (!address?.trim()) throw new Error(`[profile] missing address for ${brand}`);
        const value = esc(address);
        const print = resume ? ` data-print="${value}"` : "";
        return `<a href="mailto:${value}" class="connection-item contact-btn" ${attrs} data-copied="${copied}" data-content="${value}" data-copy-label="${copy}"${print}>${content}</a>`;
    }).join("");
}

export function skillGroups({ skills }, t) {
    return Object.entries(skills).map(([key, names]) => {
        const title = esc(t("resume.cat." + key));
        const tags = names.map((name) => `<span class="skill-tag">${esc(name)}</span>`).join("");
        return `<div class="skill-category"><h3 class="skill-category-title">${title}</h3><div class="skill-tags">${tags}</div></div>`;
    }).join("");
}
