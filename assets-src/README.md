# assets-src

Image **masters**. Nothing here is published — `public/` is what Vite copies into
`dist/`, this directory is not. Keep masters here and commit only the derived,
web-sized files into `public/`.

## profile.png

788×788 RGB master for the avatar. Generate AVIF and fallback WebP directly
from this PNG to avoid compounding compression artifacts. The photo inside
the frame is 106 CSS pixels wide up to 1024px and 186 above that. The AVIF
widths match the smaller layout at 2× and 3× (212, 318) and the larger one
at 1× and 2× (186, 372). Keep 400 for higher densities. The encoder settings
were chosen per width to keep fine hair texture within the WebP byte budget
for those four target sizes. Other pixel ratios can select a larger file.

To regenerate the AVIF files, use ImageMagick and FFmpeg with libaom.

```sh
encode_avatar() {
    n=$1
    magick assets-src/profile.png -filter Lanczos -resize ${n}x${n} -strip png:- |
        ffmpeg -v error -y -filter_threads 1 -i pipe:0 -map_metadata -1 \
            -vf scale=out_color_matrix=bt709:out_range=full:flags=lanczos+accurate_rnd+full_chroma_inp+full_chroma_int:out_h_chr_pos=128:out_v_chr_pos=128 \
            -pix_fmt yuv420p -color_range pc -color_primaries bt709 -color_trc iec61966-2-1 -colorspace bt709 \
            -c:v libaom-av1 -still-picture 1 -cpu-used 3 -threads 2 -crf "$2" -tune "$3" public/profile-$n.avif
}

# Width, CRF, tuning metric
encode_avatar 186 14 ssim
encode_avatar 212 10 psnr
encode_avatar 318 12 ssim
encode_avatar 372 14 ssim
encode_avatar 400 20 psnr
```

To regenerate the WebP files, use ImageMagick and cwebp.

```sh
for n in 200 300 400; do
    magick assets-src/profile.png -filter Lanczos -resize ${n}x${n} -strip /tmp/p$n.png
    cwebp -q 80 -sharp_yuv -m 6 /tmp/p$n.png -o public/profile-$n.webp
done
```

`public/face.webp` (788×788) is the full-size avatar used by the
[profile JSON-LD](../json-ld.js) and as the [Atom feed logo](../vite-plugin-feed.js)
in both languages.

## cards.html

This template renders the four 1200×630 social previews for the English and
Russian resume and articles indexes. It uses `profile.png` and the site's
subset font. Keep the matching URLs and localized alt text in `meta.json`.

To regenerate the JPEGs, run the following from the repository root with
Python Playwright and Chromium available. These are optional authoring tools.
The approved files were rendered with Playwright 1.62.0 and Chromium
156.0.8078.79 on Linux. The script serves all three inputs in memory.

```sh
python3 - <<'PY'
from shutil import which
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=which("chromium"))
    page = browser.new_page(viewport={"width": 1200, "height": 630})
    origin = "https://localhost/"
    for source in ["assets-src/cards.html", "assets-src/profile.png", "css/martianmono.woff2"]:
        page.route(origin + source, lambda route: route.fulfill(path=route.request.url.removeprefix(origin)))
    page.goto(origin + "assets-src/cards.html")
    page.evaluate("document.fonts.ready")
    for card in page.locator("article").all():
        name = card.get_attribute("id")
        card.screenshot(path=f"public/{name}.jpg", quality=91)
    browser.close()
PY
```

## martianmono.woff2

The font master: Martian Mono SemiExpanded Regular (a **static** instance, no
`wght` axis, typo metrics 1000/200, advance 700/1000 em) exactly as the site
shipped it before subsetting. `css/martianmono.woff2` is cut from it and must
stay metric-identical: the fallback `@font-face` overrides in `css/style.css`
are computed from these numbers.

The subset keeps full Latin-1 (accented Western letters, `«» © ° × ÷ ½`),
Russian Cyrillic (`А–я`, `Ёё`), the combining marks Russian text actually uses
(stress acute, grave, breve and diaeresis for decomposed `й`/`ё`), dashes,
quotes (`“” „ ‘’`), `… • † ‰ ‹›`, `€ ₽ № ™`, arrows `← ↑ → ↓` and `− ≈ ≠`.
Layout features: `ccmp locl mark mkmk calt` (+ kern/liga/clig/rlig if
present). `calt` matters: it centers the colon between digits (the `07:16`
clock). Dropped: Latin Extended-A/B and Additional (Central/Eastern European,
Vietnamese), non-Russian Cyrillic (Ukrainian/Belarusian `Є І Ї Ў Ґ`,
Chuvash/Bashkir) and `₴`, super/subscripts beyond `¹²³`, fractions, and the
opt-in features (`aalt case cv01 cv02 frac numr dnom ordn sinf subs sups`).
Characters outside the subset still render, via the metric-matched fallback.

```sh
pyftsubset assets-src/martianmono.woff2 \
  --unicodes="U+0020-007E,U+00A0-00FF,U+0300-0301,U+0306,U+0308,U+0401,U+0410-044F,U+0451,U+2002-2003,U+2011,U+2013-2014,U+2018-201A,U+201C-201E,U+2020-2022,U+2026,U+2030,U+2039-203A,U+20AC,U+20BD,U+2116,U+2122,U+2190-2193,U+2212,U+2248,U+2260" \
  --layout-features="ccmp,locl,mark,mkmk,calt,kern,liga,clig,rlig" \
  --flavor=woff2 --output-file=css/martianmono.woff2
```

`pnpm run check` fails if any letter on a built page is missing from the subset
(it would otherwise silently render in the fallback face), so a post that needs
more (say, Polish `ł`) tells you to add its range here and re-run the command.
