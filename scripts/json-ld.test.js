import assert from "node:assert/strict";
import { test } from "node:test";
import { indexJsonLd, profileJsonLd } from "../json-ld.js";

const special = '"quoted"\n</script>\u2028\u2029';
const page = {
    canonical: "https://tsv.one/ru/",
    origin: "https://tsv.one",
    base: "/ru",
    locale: "ru",
    t: (key) => key === "person.name" || key === "art.intro" ? special : key,
};

test("profile pages share one localized person and only the resume has breadcrumbs", () => {
    const email = "test@example.org";
    const profile = {
        skills: { testing: [special] },
        contacts: { site: { url: "https://example.org/" }, discord: { username: "someone" } },
    };
    const home = profileJsonLd(page, false, email, profile);
    const resume = profileJsonLd({ ...page, canonical: page.canonical + "resume" }, true, email, profile);
    assert.doesNotMatch(home + resume, /[<\u2028\u2029]/);
    const byType = (json) => Object.fromEntries(JSON.parse(json)["@graph"].map((item) => [item["@type"], item]));
    const a = byType(home);
    const b = byType(resume);
    assert.deepEqual(a.Person, b.Person);
    assert.equal(a.Person.name, special);
    assert.equal(a.Person.email, email);
    assert.deepEqual(a.Person.sameAs, ["https://example.org/"]);
    assert.ok(a.Person.knowsAbout.includes(special));
    assert.ok(a.Person.hasOccupation.skills.includes(special));
    assert.equal(a.ProfilePage.name, "schema.page_home");
    assert.equal(b.ProfilePage.name, "schema.page_resume");
    assert.equal(a.BreadcrumbList, undefined);
    assert.equal(b.BreadcrumbList.itemListElement[0].item, page.canonical);
});

test("blog translations and card titles round-trip in one script-safe graph", () => {
    const items = [{ "@type": "ListItem", name: special }];
    const json = indexJsonLd({ ...page, canonical: page.canonical + "articles/" }, items);
    assert.doesNotMatch(json, /[<\u2028\u2029]/);
    const [blog, list] = JSON.parse(json)["@graph"];
    assert.equal(blog.description, special);
    assert.equal(blog.author.name, special);
    assert.deepEqual(list.itemListElement, items);
});
