# 官網

蝦皮消費紀錄匯出的多語系行銷網站。版型與文案分開維護，由建置腳本產生純靜態 HTML，GitHub Pages 從儲存庫根目錄發布。

網址：<https://shopee-expense.stack-base.com/>

## 檔案結構

```text
/
├── index.html                 繁體中文（預設語系、x-default）── 建置產生
├── en/ id/ vi/ th/ ja/ ko/ zh-hans/
│   └── index.html             各語系頁面 ── 建置產生
├── sitemap.xml                網站地圖，含 hreflang 語系對照 ── 建置產生
├── robots.txt                 搜尋引擎與 AI 爬蟲規則（手動維護）
├── llms.txt                   給生成式 AI 引擎的網站摘要（手動維護）
├── CNAME                      GitHub Pages 自訂網域
├── .nojekyll                  讓 GitHub Pages 直接提供檔案
├── scripts/
│   └── build_site.py          建置腳本（只用 Python 標準函式庫）
└── site/
    ├── README.md              本說明
    ├── src/
    │   ├── page.html          唯一的頁面版型
    │   └── locales/           各語系文案，一個語系一個 JSON
    │       ├── zh-Hant-TW.json   參考語系：其他語系的結構必須與它一致
    │       ├── en.json  id.json  vi.json  th.json
    │       └── ja.json  ko.json  zh-Hans.json
    └── assets/
        ├── css/
        │   ├── tokens.css     設計變數與各語系字體
        │   ├── base.css       重設、排版、按鈕、圖示、捲動淡入
        │   ├── layout.css     導覽列、語系選單、區塊、頁尾
        │   └── components.css 各區塊元件，依頁面順序排列
        ├── js/main.js         導覽列狀態、語系選單收合、捲動淡入
        ├── icons/sprite.svg   SVG 圖示集（建置時內嵌進每一頁）
        └── images/            logo、favicon、apple-touch-icon、og-image
```

`logo.svg`、`favicon-32.png`、`apple-touch-icon.png` 複製自 `browser-extension/assets/`。更新品牌圖時請一併更新。

## 修改內容與建置

1. 改文案：編輯 `site/src/locales/<語系>.json`。
2. 改版面：編輯 `site/src/page.html` 或 `site/assets/css/`。
3. 在儲存庫根目錄執行：

   ```bash
   python scripts/build_site.py
   ```

4. 提交 `site/src/` 的變更，以及重新產生的 `index.html`、各語系 `index.html` 與 `sitemap.xml`。

**不要直接編輯輸出的 `index.html`**，下次建置會被覆蓋。

建置腳本會自動處理：

- 從 `browser-extension/manifest.json` 讀取版本號。
- 依各地習慣格式化最後更新日期（泰文使用佛曆）。日期在 `build_site.py` 的 `UPDATED` 設定，改版時一併更新。
- 檢查每個語系的鍵與清單長度都和 `zh-Hant-TW.json` 一致，缺漏時中止並列出差異。
- 產生 `hreflang`、`canonical`、Open Graph 語系標記與 JSON-LD 結構化資料。
- 把 `site/assets/icons/sprite.svg` 內嵌到每一頁，版型以 `<use href="#圖示名稱"/>` 引用。

### 版型語法

| 語法 | 用途 |
| --- | --- |
| `{{hero.title}}` | 輸出文案，可含 HTML（文案為專案自有內容） |
| `{{meta.title\|attr}}` | 放進屬性時使用：移除標籤並跳脫引號 |
| `{{features.items.0.title}}` | 以數字索引取清單中的項目 |
| `{{#faq.items}}…{{q}}…{{/faq.items}}` | 重複輸出清單；`{{.}}` 代表目前項目 |

文案中可使用 `{version}`、`{date}`、`{iso_date}`，建置時替換為版本號與當地格式的日期。

## 語系

| 語系 | 路徑 | `lang`／`hreflang` |
| --- | --- | --- |
| 繁體中文（預設） | `/` | `zh-Hant-TW` |
| English | `/en/` | `en` |
| Bahasa Indonesia | `/id/` | `id` |
| Tiếng Việt | `/vi/` | `vi` |
| ภาษาไทย | `/th/` | `th` |
| 日本語 | `/ja/` | `ja` |
| 한국어 | `/ko/` | `ko` |
| 简体中文 | `/zh-hans/` | `zh-Hans` |

在地化原則：

- 使用當地慣用詞彙，例如簡體中文用「扩展程序、导出、数据、默认、登录」，日文用「家計簿、デベロッパー モード」，各語系的 Chrome 設定名稱沿用該語言 Chrome 介面的實際字樣。
- 擴充功能介面為繁體中文。非中文語系提到按鈕或頁面時，以當地語言說明，並在括號附上中文原文，例如 `My Purchase (我的購買)`；步驟卡片的按鈕標籤直接顯示中文原文，方便對照畫面。
- 印尼、越南、泰國也有當地的蝦皮網站，FAQ 需明確說明目前只支援 shopee.tw。
- 金額維持新台幣 `NT$`，因為資料來自蝦皮台灣。

新增語系：

1. 複製 `zh-Hant-TW.json` 為新檔，例如 `ms.json`，翻譯所有值，設定 `meta.lang`、`hreflang`、`og_locale`、`path`、`native_name`。
2. 在 `scripts/build_site.py` 的 `LOCALES` 加入語系代碼；若需要，在 `format_date` 加入當地日期格式。
3. 若需要不同字體，在 `tokens.css` 以 `:root:lang(xx)` 覆寫 `--font-sans`。
4. 在 `llms.txt` 與 `README.md` 的官網連結補上新語系。
5. 執行建置。

## SEO 與 GEO

GEO（Generative Engine Optimization）的目標是讓 ChatGPT、Claude、Perplexity、Google AI 摘要等生成式引擎能正確理解並引用本站；做法同時符合傳統 SEO。

| 項目 | 位置 | 作用 |
| --- | --- | --- |
| 產品定義句 | 「功能」區引言 | 一句話說明產品是什麼、給誰用、能做什麼，方便引擎直接引用；費用、支援範圍、資料存放等事實分散在 FAQ 與安裝卡片 |
| 痛點與比較表 | 「痛點」「比較」區塊 | 以具體情境與表格回答「為什麼需要」 |
| 金額計算範例 | 「金額怎麼算」區塊 | 可驗證的具體數字（NT$99 × 2 → 實付 NT$197） |
| 問句式 FAQ | 「常見問題」 | 對應使用者實際會問 AI 的問題 |
| JSON-LD | 每頁 `<head>` | `SoftwareApplication`、`FAQPage`、`HowTo`、`WebPage`、`WebSite`，內容與頁面可見文字一致 |
| 多語系標記 | `hreflang`、`canonical`、`og:locale`、`sitemap.xml` | 讓各語系頁面互相對應，避免被視為重複內容 |
| 更新日期 | 摘要與頁尾的 `<time>`、`dateModified`、`lastmod` | 讓引擎判斷資訊新舊 |
| `llms.txt` | 根目錄 | 給 AI 引擎的精簡摘要與連結 |
| `robots.txt` | 根目錄 | 明確允許搜尋引擎與 AI 爬蟲，並指向 sitemap |

維護時請注意：

- FAQ、HowTo 的結構化資料直接取自頁面文案，改文案即同步更新，不要另外手寫 JSON-LD。
- 只寫可驗證的事實；功能或支援範圍改變時，同步更新各語系的摘要、FAQ 與 `llms.txt`。
- 專案目前沒有 LICENSE 檔，文案使用「原始碼公開」而非「開源授權」。加入授權條款後，可在摘要與 JSON-LD 補上授權資訊。

## 本機預覽

建置後直接用瀏覽器開啟 `index.html` 即可。圖示集在建置時內嵌進每一頁，用 `file://` 開啟也能正常顯示。

若要測試語系切換的網址，也可以在儲存庫根目錄啟動本機伺服器：

```bash
python -m http.server 8000
```

再開啟 <http://localhost:8000/>。

## 發布

網站以自訂網域 `shopee-expense.stack-base.com` 發布在 GitHub Pages：

1. GitHub 儲存庫 → Settings → Pages → Source 選 `main` 分支、`/ (root)`。
2. Custom domain 填入 `shopee-expense.stack-base.com`（與根目錄的 `CNAME` 檔一致），DNS 檢查通過後勾選 Enforce HTTPS。
3. 在 `stack-base.com` 的 DNS 新增 CNAME 記錄：`shopee-expense` → `bruce-yang-422.github.io`。

更換網域時，同步修改 `CNAME`、`scripts/build_site.py` 的 `BASE_URL`、`robots.txt`、`llms.txt` 與 README 的官網連結，再重新建置。

根目錄發布時，儲存庫中所有已提交的檔案都會公開。訂單匯出檔已列在 `.gitignore`，提交前仍請確認沒有含個資的檔案。
