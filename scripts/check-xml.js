import { SaxesParser } from "saxes";
import { checkAlternates } from "./check-links.js";
import { abs, cleanUrl, localeOf } from "../i18n-paths.js";
import { isTimestamp, postSlug } from "../post-data.js";

const SITEMAP = "http://www.sitemaps.org/schemas/sitemap/0.9";
const ATOM = "http://www.w3.org/2005/Atom";
const XHTML = "http://www.w3.org/1999/xhtml";

// A namespace-aware parse catches malformed documents even when no expected
// elements match. Only direct children can provide a URL, an Atom id or a date.
function parse(xml) {
    const parser = new SaxesParser({ xmlns: true });
    const stack = [{ children: [] }];
    parser.on("opentag", ({ local, uri, attributes }) => {
        const node = { local, uri, attributes, children: [], text: "" };
        stack.at(-1).children.push(node);
        stack.push(node);
    });
    const append = (text) => { stack.at(-1).text += text; };
    parser.on("text", append);
    parser.on("cdata", append);
    parser.on("closetag", () => stack.pop());
    parser.write(xml).close();
    return stack[0].children[0];
}

function children(node, name, uri = node.uri) {
    return node.children.filter((child) => child.local === name && child.uri === uri);
}

function required(node, name) {
    const matches = children(node, name);
    if (matches.length !== 1 || !matches[0].text.trim() || matches[0].children.length) {
        throw new Error(`expected one nonempty <${name}> in <${node.local}>`);
    }
    return matches[0].text.trim();
}

function checkDate(node, name) {
    const value = required(node, name);
    if (!isTimestamp(value)) throw new Error(`invalid <${name}> date "${value}"`);
}

export function checkXml(rel, xml, pages, checkUrl) {
    const sitemap = rel === "sitemap.xml";
    const root = parse(xml);
    const name = sitemap ? "urlset" : "feed";
    if (root.local !== name || root.uri !== (sitemap ? SITEMAP : ATOM)) {
        throw new Error(`expected <${name}> with the correct namespace`);
    }
    const available = new Set(pages);
    const expected = new Map(pages
        .filter((page) => sitemap ? !/(^|\/)404\.html$/.test(page) : postSlug(page) && localeOf(page) === localeOf(rel))
        .map((page) => [abs(cleanUrl(page)), page]));

    function links(node, uri, page) {
        const pairs = [];
        for (const link of children(node, "link", uri)) {
            const href = link.attributes.href?.value;
            if (!href) throw new Error("missing <link href>");
            if (uri === XHTML && link.attributes.rel?.value === "alternate") {
                pairs.push([link.attributes.hreflang?.value, href]);
            } else {
                checkUrl(href, rel, true);
            }
        }
        if (uri === XHTML) {
            const problems = checkAlternates(page, pairs, available);
            if (problems.length) throw new Error(problems.join(", "));
        }
    }

    if (!sitemap) {
        if (required(root, "id") !== abs("/" + rel)) throw new Error("wrong feed id");
        checkDate(root, "updated");
        links(root, ATOM);
    }
    for (const item of children(root, sitemap ? "url" : "entry")) {
        const url = required(item, sitemap ? "loc" : "id");
        const page = expected.get(url);
        if (!expected.delete(url)) throw new Error(`unexpected or duplicate URL ${url}`);
        checkDate(item, sitemap ? "lastmod" : "updated");
        if (!sitemap) checkDate(item, "published");
        links(item, sitemap ? XHTML : ATOM, page);
    }
    if (expected.size) throw new Error(`missing URLs: ${[...expected.keys()].join(", ")}`);
}
