// Serialize the complete graph once, after all localized values are in place.
// An HTML parser recognizes a closing script tag even inside a JSON string.
export function jsonLd(graph) {
    return JSON.stringify({ "@context": "https://schema.org", "@graph": graph })
        .replace(/</g, "\\u003c")
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029");
}

function breadcrumb({ canonical, origin, base, t }, title) {
    return {
        "@type": "BreadcrumbList",
        "@id": `${canonical}#breadcrumb`,
        itemListElement: [
            { "@type": "ListItem", position: 1, name: t("art.crumb_home"), item: `${origin}${base}/` },
            { "@type": "ListItem", position: 2, name: title },
        ],
    };
}

export function profileJsonLd(page, resume, email) {
    const { canonical, origin, locale, t } = page;
    const url = `${origin}/`;
    const name = t("person.name");
    const alternateName = [t("person.name_alt"), "Hekzory"];
    const website = { "@id": `${url}#website` };
    const person = { "@id": `${url}#person` };
    const image = { "@id": `${url}#primaryimage` };
    return jsonLd([
        {
            "@type": "WebSite",
            ...website,
            url, name, alternateName,
            description: t("schema.site_desc"),
            inLanguage: locale,
            publisher: person,
        },
        {
            "@type": "ProfilePage",
            "@id": `${canonical}#profilepage`,
            url: canonical,
            name: t(resume ? "schema.page_resume" : "schema.page_home"),
            isPartOf: website,
            primaryImageOfPage: image,
            mainEntity: person,
            inLanguage: locale,
        },
        {
            "@type": "Person",
            ...person,
            name,
            givenName: t("person.given"),
            familyName: t("person.family"),
            alternateName, url, image, email,
            jobTitle: t("home.role"),
            description: t("schema.person_desc"),
            worksFor: { "@type": "Organization", name: "VK", url: "https://vk.company/" },
            hasOccupation: {
                "@type": "Occupation",
                name: t("home.role"),
                occupationLocation: { "@type": "City", name: "Moscow" },
                skills: "DevOps, CI/CD, Python, Go, Docker, Consul Service Mesh, Linux",
            },
            alumniOf: {
                "@type": "CollegeOrUniversity",
                name: t("resume.edu.school"),
                url: "https://www.mirea.ru/",
            },
            hasCredential: {
                "@type": "EducationalOccupationalCredential",
                credentialCategory: "bachelor degree",
                name: t("resume.edu.degree"),
                description: t("resume.edu.honors"),
            },
            address: { "@type": "PostalAddress", addressLocality: "Moscow", addressCountry: "RU" },
            knowsAbout: [
                "DevOps", "CI/CD", "Python", "Go", "SQL", "Docker", "Podman", "Jenkins", "GitLab CI/CD",
                "TeamCity", "Consul Service Mesh", "Nginx", "Kafka", "Linux", "pytest", "PostgreSQL",
                "ClickHouse", "Redis", "Grafana", "Prometheus",
            ],
            knowsLanguage: ["en", "ru"],
            sameAs: [
                "https://github.com/hekzory",
                "https://orcid.org/0009-0007-1432-8604",
                "https://vk.com/hekzo",
                "https://t.me/hekzory",
                "https://steamcommunity.com/id/hekzory/",
            ],
        },
        ...(resume ? [breadcrumb(page, t("resume.crumb"))] : []),
        {
            "@type": "ImageObject",
            ...image,
            url: `${url}face.webp`,
            contentUrl: `${url}face.webp`,
            width: 788,
            height: 788,
            caption: name,
        },
    ]);
}

export function indexJsonLd(page, items) {
    const { canonical, origin, locale, t } = page;
    const title = t("art.title");
    const name = t("person.name");
    return jsonLd([
        {
            "@type": "Blog",
            "@id": `${canonical}#blog`,
            url: canonical,
            name: `${title} - ${name}`,
            description: t("art.intro"),
            inLanguage: locale,
            isPartOf: { "@id": `${origin}/#website` },
            author: { "@type": "Person", "@id": `${origin}/#person`, name, url: `${origin}/` },
            mainEntity: { "@id": `${canonical}#postlist` },
        },
        { "@type": "ItemList", "@id": `${canonical}#postlist`, itemListElement: items },
        breadcrumb(page, title),
    ]);
}
