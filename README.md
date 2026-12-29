![GitHub Actions](https://img.shields.io/badge/github%20actions-%232671E5.svg?style=for-the-badge&logo=githubactions&logoColor=white)
![GitHub Pages](https://img.shields.io/badge/github%20pages-222222?style=for-the-badge&logo=github&logoColor=white)
[![Licence](https://img.shields.io/github/license/Hekzory/hekzory.github.io?style=for-the-badge)](./LICENSE)

[![Build & Deploy](https://github.com/Hekzory/hekzory.github.io/actions/workflows/deploy.yml/badge.svg)](https://github.com/Hekzory/hekzory.github.io/actions/workflows/deploy.yml)
[![CodeQL](https://github.com/Hekzory/hekzory.github.io/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/Hekzory/hekzory.github.io/actions/workflows/github-code-scanning/codeql)

<h1 align="center">
GitHub-репозиторий сайта-визитки
</h1>

<p align="center">
<img height="400" src="./public/preview.jpg" alt="Главная страница Олега Цветкова">
</p>

<p align="center">
Содержит краткую информацию и контакты · <a href="https://tsv.one/">tsv.one</a>
</p>

## Локальная сборка

Нужны Git, Node.js ≥ 24.21.0 и версия pnpm из поля `packageManager` в
[`package.json`](./package.json). В [CI](./.github/workflows/deploy.yml) используется Node.js 26.

Из корня репозитория:

```sh
pnpm install --frozen-lockfile
pnpm run build && pnpm run check
```

Сборка сохраняет сайт в `dist/`. Проверка валидирует собранные страницы,
ссылки и метаданные, а затем запускает тесты.

По умолчанию Vite запрашивает версию ядра у CachyOS. Чтобы пропустить
этот запрос и вывести на главной `linux-cachyos` без номера версии,
запустите `SKIP_CACHYOS=1 pnpm run build` или `SKIP_CACHYOS=1 pnpm run dev`.

Для точных дат `<lastmod>` в `sitemap.xml` нужна полная история Git:
в клоне с `--depth` сборка подставляет своё время. Чтобы догрузить историю,
выполните `git fetch --unshallow`.

## Контакты, навыки и публикации

Контакты и группы навыков хранятся в [profile-data.json](./profile-data.json),
основная почта — в `authorEmail` в [meta.json](./meta.json).
Профиль, резюме, печатные контакты и JSON-LD собираются из этих данных.
Доступные языки и список статей определяются по опубликованным переводам.

Для `/llms.txt` используется [шаблон](./templates/llms.txt).
В списке публикаций у каждой статьи одна ссылка, предпочтительно на английскую версию.
Описание берётся из поля `description` перевода в `articles/*.post.json`.
Чтобы использовать отдельный текст для этого списка, задайте `llmsDescription` рядом с `description`.

## Иллюстрации в статьях

Оставьте `{{article_figure}}` отдельной строкой между абзацами. По умолчанию
сайт и Atom подставляют картинку из `image` в `articles/<slug>.post.json`.
Чтобы показать таблицу в том же месте, добавьте в запись поле `figure`.

```json
{
    "figure": {
        "type": "table",
        "title": { "en": "Build time", "ru": "Время сборки" },
        "columns": [
            { "label": { "en": "Command", "ru": "Команда" }, "format": "code" },
            { "label": "ms", "format": "number" }
        ],
        "rows": [["pnpm run build", 978]]
    }
}
```

Формат колонки по умолчанию — `text`. Для `code` можно указать несколько команд
массивом, каждая выделяется отдельно. Формат `number` выравнивает значения
вправо, а `path` разрешает перенос после `/`. Заголовок, подписи колонок,
ячейки и необязательные `subtitle`, `footer` и `caption` поддерживают переводы
`{ "en": "…", "ru": "…" }`. Примеры есть в [выводе сборки](./articles/why-this-blog.post.json)
и [сравнении команд](./articles/uv-in-production-caveats.post.json).

Для таблицы картинка не обязательна. Если `image` задано, оно остаётся
в Open Graph, Twitter и JSON-LD. Подпись под таблицей берётся из
`figure.caption` или `image.caption`. Чтобы вернуть картинку в текст,
удалите `figure` из записи. Шаблон и оба перевода статьи останутся прежними.
