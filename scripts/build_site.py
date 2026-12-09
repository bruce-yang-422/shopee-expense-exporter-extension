"""產生官網各語系靜態頁與 sitemap.xml。

用法（在儲存庫根目錄）：
    python scripts/build_site.py

輸入：
    site/src/page.html          版型，使用 {{key}}、{{key|attr}}、{{#list}}…{{/list}} 語法
    site/src/locales/*.json     各語系文案，結構必須與 zh-Hant-TW.json 一致
    browser-extension/manifest.json   版本號
輸出：
    index.html、<語系路徑>/index.html、sitemap.xml

只使用 Python 標準函式庫。版型與文案皆為專案自有內容，{{key}} 直接輸出 HTML；
放進屬性的值請用 {{key|attr}}，會移除標籤並跳脫引號。
"""
from __future__ import annotations

import datetime as dt
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "site" / "src"
BASE_URL = "https://shopee-expense.stack-base.com/"
REPO_URL = "https://github.com/bruce-yang-422/shopee-expense-exporter-extension"
ZIP_URL = REPO_URL + "/releases/download/v0.1.0/shopee-expense-exporter-extension-v0.1.0.zip?download=1"
OG_IMAGE = BASE_URL + "site/assets/images/og-image.jpg"
LOGO = BASE_URL + "site/assets/images/logo.svg"

# 最後更新日期：改版時調整。
UPDATED = dt.date(2026, 12, 9)

# 語系順序即語系選單順序。第一個為預設語系（根目錄、x-default）。
LOCALES = ["zh-Hant-TW", "en", "id", "vi", "th", "ja", "ko", "zh-Hans"]
REFERENCE = LOCALES[0]

TH_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
             "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"]
ID_MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni",
             "Juli", "Agustus", "September", "Oktober", "November", "Desember"]
EN_MONTHS = ["January", "February", "March", "April", "May", "June",
             "July", "August", "September", "October", "November", "December"]


def format_date(code: str, d: dt.date) -> str:
    """依各地習慣寫日期；泰文使用佛曆。"""
    if code in ("zh-Hant-TW",):
        return f"{d.year} 年 {d.month} 月 {d.day} 日"
    if code in ("zh-Hans", "ja"):
        return f"{d.year}年{d.month}月{d.day}日"
    if code == "ko":
        return f"{d.year}년 {d.month}월 {d.day}일"
    if code == "th":
        return f"{d.day} {TH_MONTHS[d.month - 1]} {d.year + 543}"
    if code == "vi":
        return f"ngày {d.day} tháng {d.month} năm {d.year}"
    if code == "id":
        return f"{d.day} {ID_MONTHS[d.month - 1]} {d.year}"
    return f"{EN_MONTHS[d.month - 1]} {d.day}, {d.year}"


# ---------- 迷你版型引擎 ----------
TOKEN = re.compile(r"\{\{([#/]?)\s*([\w.\-]+|\.)(\|attr)?\s*\}\}")
TAG = re.compile(r"<[^>]+>")


def plain(value: str) -> str:
    return html.unescape(TAG.sub("", value))


def lookup(stack: list, name: str):
    if name == ".":
        return stack[0]
    for ctx in stack:
        value, found = ctx, True
        for part in name.split("."):
            if isinstance(value, dict) and part in value:
                value = value[part]
            elif isinstance(value, list) and part.isdigit() and int(part) < len(value):
                value = value[int(part)]
            else:
                found = False
                break
        if found:
            return value
    raise KeyError(name)


def render(tpl: str, stack: list) -> str:
    out, pos = [], 0
    while (m := TOKEN.search(tpl, pos)):
        out.append(tpl[pos:m.start()])
        kind, name, attr = m.groups()
        if kind == "#":
            depth, cursor = 1, m.end()
            while depth:
                n = TOKEN.search(tpl, cursor)
                if n is None:
                    raise ValueError(f"區段 {name} 沒有結尾")
                if n.group(2) == name:
                    depth += 1 if n.group(1) == "#" else -1 if n.group(1) == "/" else 0
                cursor = n.end()
            inner = tpl[m.end():n.start()]
            for item in lookup(stack, name):
                out.append(render(inner, [item] + stack))
            pos = cursor
        elif kind == "/":
            raise ValueError(f"多出的結尾 {name}")
        else:
            value = str(lookup(stack, name))
            out.append(html.escape(plain(value)) if attr else value)
            pos = m.end()
    out.append(tpl[pos:])
    return "".join(out)


# ---------- 語系資料 ----------
def shape(value, path="") -> list[str]:
    """列出資料結構（鍵與清單長度），用來確認各語系與參考語系一致。"""
    if isinstance(value, dict):
        return [p for k, v in value.items() for p in shape(v, f"{path}.{k}" if path else k)]
    if isinstance(value, list):
        return [f"{path}[{len(value)}]"] + [p for i, v in enumerate(value) for p in shape(v, f"{path}.{i}")]
    return [path]


def fill_tokens(value, tokens: dict):
    if isinstance(value, dict):
        return {k: fill_tokens(v, tokens) for k, v in value.items()}
    if isinstance(value, list):
        return [fill_tokens(v, tokens) for v in value]
    if isinstance(value, str):
        for key, token in tokens.items():
            value = value.replace("{" + key + "}", token)
    return value


def page_url(locale: dict) -> str:
    return BASE_URL + locale["meta"]["path"]


def build_jsonld(locale: dict, code: str, all_locales: dict) -> str:
    url = page_url(locale)
    names = [all_locales[c]["brand"]["name"] for c in LOCALES if c != code]
    graph = [
        {"@type": "WebSite", "@id": BASE_URL + "#website", "url": BASE_URL,
         "name": all_locales[REFERENCE]["brand"]["name"], "inLanguage": LOCALES},
        {"@type": "WebPage", "@id": url + "#webpage", "url": url, "name": plain(locale["meta"]["title"]),
         "description": plain(locale["meta"]["description"]), "inLanguage": code,
         "isPartOf": {"@id": BASE_URL + "#website"}, "about": {"@id": url + "#app"},
         "primaryImageOfPage": OG_IMAGE, "dateModified": UPDATED.isoformat()},
        {"@type": "SoftwareApplication", "@id": url + "#app", "name": locale["brand"]["name"],
         "alternateName": list(dict.fromkeys(names)), "description": plain(locale["app"]["description"]),
         "applicationCategory": "FinanceApplication", "applicationSubCategory": "Browser extension",
         "operatingSystem": "Windows, macOS, Linux, ChromeOS", "browserRequirements": "Google Chrome (Manifest V3)",
         "softwareVersion": locale["_version"], "inLanguage": "zh-Hant-TW",
         "featureList": [plain(f) for f in locale["app"]["features"]],
         "image": LOGO, "screenshot": OG_IMAGE, "downloadUrl": ZIP_URL, "installUrl": url + "#install",
         "offers": {"@type": "Offer", "price": "0", "priceCurrency": "TWD"},
         "author": {"@type": "Person", "name": "bruce-yang-422", "url": "https://github.com/bruce-yang-422"},
         "sameAs": [REPO_URL]},
        {"@type": "HowTo", "@id": url + "#howto", "name": plain(locale["howto"]["name"]),
         "description": plain(locale["howto"]["description"]), "inLanguage": code,
         "tool": [{"@type": "HowToTool", "name": "Google Chrome"}],
         "step": [{"@type": "HowToStep", "position": i, "name": plain(s["name"]), "text": plain(s["text"])}
                  for i, s in enumerate(locale["howto"]["steps"], 1)]},
        {"@type": "FAQPage", "@id": url + "#faq", "inLanguage": code,
         "mainEntity": [{"@type": "Question", "name": plain(item["q"]),
                         "acceptedAnswer": {"@type": "Answer", "text": plain(item["a"])}}
                        for item in locale["faq"]["items"]]},
    ]
    data = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=2)
    return data.replace("</", "<\\/")


def inline_sprite() -> str:
    """把圖示集內嵌進頁面：外部 SVG 的 <use> 在 file:// 下會被瀏覽器擋下，內嵌則都能顯示。"""
    svg = (ROOT / "site" / "assets" / "icons" / "sprite.svg").read_text(encoding="utf-8")
    svg = re.sub(r"<!--.*?-->\s*", "", svg, flags=re.S).strip()
    return svg.replace("<svg ", '<svg aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden" ', 1)


def build_sitemap(locales: dict) -> str:
    alternates = "".join(
        f'    <xhtml:link rel="alternate" hreflang="{locales[c]["meta"]["hreflang"]}" href="{page_url(locales[c])}"/>\n'
        for c in LOCALES
    ) + f'    <xhtml:link rel="alternate" hreflang="x-default" href="{BASE_URL}"/>\n'
    urls = "".join(
        f"  <url>\n    <loc>{page_url(locales[c])}</loc>\n    <lastmod>{UPDATED.isoformat()}</lastmod>\n{alternates}  </url>\n"
        for c in LOCALES
    )
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
            f"{urls}</urlset>\n")


def main() -> int:
    template = (SRC / "page.html").read_text(encoding="utf-8")
    sprite = inline_sprite()
    version = json.loads((ROOT / "browser-extension" / "manifest.json").read_text(encoding="utf-8"))["version"]

    raw = {c: json.loads((SRC / "locales" / f"{c}.json").read_text(encoding="utf-8")) for c in LOCALES}
    expected = set(shape(raw[REFERENCE]))
    problems = []
    for code, data in raw.items():
        got = set(shape(data))
        if got != expected:
            problems.append(f"{code}: 缺少 {sorted(expected - got)[:8]}，多出 {sorted(got - expected)[:8]}")
    if problems:
        print("語系結構與 zh-Hant-TW.json 不一致：\n  " + "\n  ".join(problems), file=sys.stderr)
        return 1

    locales = {}
    for code, data in raw.items():
        tokens = {"version": version, "date": format_date(code, UPDATED), "iso_date": UPDATED.isoformat()}
        locales[code] = fill_tokens(data, tokens) | {"_version": version}

    for code in LOCALES:
        locale = locales[code]
        path = locale["meta"]["path"]
        root = "../" * path.count("/")
        languages = []
        for other in LOCALES:
            target = locales[other]["meta"]
            href = root + target["path"] if target["path"] else root or "./"
            languages.append({"name": target["native_name"], "href": href, "hreflang": target["hreflang"],
                              "lang": target["lang"], "current": ' aria-current="page"' if other == code else ""})
        context = locale | {
            "root": root,
            "page_url": page_url(locale),
            "repo_url": REPO_URL,
            "zip_url": ZIP_URL,
            "og_image": OG_IMAGE,
            "languages": languages,
            "alternates": [{"hreflang": locales[c]["meta"]["hreflang"], "href": page_url(locales[c])} for c in LOCALES]
                          + [{"hreflang": "x-default", "href": BASE_URL}],
            "og_alternates": [locales[c]["meta"]["og_locale"] for c in LOCALES if c != code],
            "jsonld": build_jsonld(locale, code, locales),
            "sprite": sprite,
        }
        out = ROOT / path / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(render(template, [context]), encoding="utf-8", newline="\n")
        print(f"{code:<11} -> {out.relative_to(ROOT).as_posix()}")

    (ROOT / "sitemap.xml").write_text(build_sitemap(locales), encoding="utf-8", newline="\n")
    print("sitemap     -> sitemap.xml")
    return 0


if __name__ == "__main__":
    sys.exit(main())
