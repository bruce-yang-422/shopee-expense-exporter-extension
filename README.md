<p align="center">
  <img src="./docs/assets/readme-banner.png" width="100%" alt="蝦皮消費紀錄匯出 Shopee Expense Exporter，搭配橘色購物袋、發票及匯出箭頭">
</p>

<h1 align="center">蝦皮消費紀錄匯出小工具</h1>

<p align="center">
  <a href="https://shopee-expense.stack-base.com/"><img src="https://img.shields.io/badge/官網-Website-EE4D2D?style=flat-square&logo=googlechrome&logoColor=white" alt="官網"></a>
  <a href="https://github.com/bruce-yang-422/shopee-expense-exporter-extension"><img src="https://img.shields.io/badge/GitHub-Repository-181717?style=flat-square&logo=github" alt="GitHub"></a>
  <img src="https://img.shields.io/badge/Chrome-Extension-4285F4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome Extension">
  <img src="https://img.shields.io/badge/Manifest-V3-EE4D2D?style=flat-square" alt="Manifest V3">
  <img src="https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black" alt="JavaScript">
  <img src="https://img.shields.io/badge/Storage-IndexedDB-4B5563?style=flat-square" alt="IndexedDB">
</p>

把蝦皮台灣買家端的購買紀錄整理成可搜尋的本機帳本，方便日常記帳及核對信用卡帳單、銀行扣款。管理後台提供消費趨勢、訂單明細、試算表對帳 CSV，以及可匯入還原的訂單備份 JSON。

<p align="center">
  <b>官網</b>：
  <a href="https://shopee-expense.stack-base.com/">繁體中文</a> ｜
  <a href="https://shopee-expense.stack-base.com/en/">English</a> ｜
  <a href="https://shopee-expense.stack-base.com/id/">Bahasa Indonesia</a> ｜
  <a href="https://shopee-expense.stack-base.com/vi/">Tiếng Việt</a> ｜
  <a href="https://shopee-expense.stack-base.com/th/">ภาษาไทย</a> ｜
  <a href="https://shopee-expense.stack-base.com/ja/">日本語</a> ｜
  <a href="https://shopee-expense.stack-base.com/ko/">한국어</a> ｜
  <a href="https://shopee-expense.stack-base.com/zh-hans/">简体中文</a>
</p>

## 安裝

1. [下載 v0.1.0 擴充功能 ZIP](https://github.com/bruce-yang-422/shopee-expense-exporter-extension/releases/download/v0.1.0/shopee-expense-exporter-extension-v0.1.0.zip?download=1)並解壓縮。
2. 在 Chrome 開啟 `chrome://extensions/`，啟用右上角的「開發人員模式」。
3. 點選「載入未封裝項目」，選擇解壓後內含 `manifest.json` 的資料夾。若使用 Git 複製原始碼，請選擇 [browser-extension/](./browser-extension/)。
4. 從 Chrome 工具列的擴充功能選單開啟「蝦皮消費紀錄採集」。

擴充功能可直接載入，無需安裝 Python 或執行建置指令。

## 開始使用

1. **找訂單**。登入蝦皮台灣並開啟「我的購買」的「全部」分頁，再從擴充功能按「掃描購買清單」。達到單輪上限可按「繼續掃描」。掃完整份清單後，日後可按「找新訂單」。預設每輪最多查看 50 筆，可在進階設定調整或關閉上限。
2. **補明細**。按「補齊明細」，工具會依已保存的訂單逐筆開啟明細頁。停下來後可從待補明細繼續，已存明細預設略過。
3. **查帳與下載**。按「開啟管理後台」。在「總覽統計」查看實付趨勢、最高金額訂單與月份，在「訂單明細」依日期、商品或訂單狀態查詢。點訂單編號可查看付款方式、發票號碼與包裹費用，按 `Esc` 關閉詳情。

管理後台預設顯示台灣時間的當月，可多選月份。「有效訂單」涵蓋待出貨、待收貨、已送達及訂單已完成，符合這些狀態的部分退款訂單也會保留。消費合計按整筆訂單的淨支出加總，同一筆訂單即使有多件商品也只算一次。只掃到清單的訂單會標示「資料不完整」，補齊明細後才納入統計與匯出。

如果已採集的訂單缺少付款方式或發票號碼，可在外掛選擇「進階設定」中的「重撈已採集訂單」。它會重新讀取整批已採集訂單，是否能補齊取決於蝦皮明細有沒有提供相關資料。

## 對帳匯出與備份還原

已完成的退貨或退款可從「訂單明細」開啟對應訂單，選「登記已確認退款」，填入累計已退款金額。總覽會以原始實付扣除已登記的退款計算淨支出，CSV 分別列出原始實付、退款和淨支出。蝦皮退貨／退款頁面可從訂單明細上方開啟。

例如原始實付 NT$515，蝦皮確認已退 NT$200，登記後這筆會顯示「已部分退款」，淨支出為 NT$315。部分退貨請依已完成的退款金額登記，商品列保留原始購買資料。

| 檔案 | 操作位置 | 用途 |
| --- | --- | --- |
| 對帳 CSV | 訂單明細 → 下載對帳 CSV | 匯出全部已取得明細的訂單，適合記帳及製作樞紐分析表。每項商品一列，前 3 欄為訂單編號、訂單日期和訂單狀態。「實付金額（可加總）」每筆訂單只填一次，請依幣別加總。 |
| 訂單備份 JSON | 備份與還原 → 匯出／匯入訂單備份 JSON | 保存訂單、商品、識別碼、狀態代碼和包裹費用。匯入時依訂單 ID 合併，保留較新的紀錄。 |
| 偏好設定 JSON | 備份與還原 → 匯出／匯入偏好設定 JSON | 保存外觀、掃描上限開關和每輪筆數。 |

換機或重裝前可匯出兩份 JSON。待補明細佇列和採集進度留在原瀏覽器。

## 資料存放

訂單以 IndexedDB 存在目前的瀏覽器設定檔，外觀與掃描偏好使用 Chrome 擴充功能的本機儲存。工具從已登入的蝦皮購買頁取得資料，沒有雲端同步設定。訂單匯出檔可能包含購買明細及發票號碼，請妥善保管。

## 開發與問題回報

| 目錄 | 內容 |
| --- | --- |
| [browser-extension/](./browser-extension/) | Chrome 擴充功能的 Manifest、程式碼與資產。 |
| `browser-extension/dist/` | 本機測試用的建置副本。 |
| [browser-extension/release/](./browser-extension/release/) | Chrome 線上應用程式商店的 ZIP 封裝放在這裡，ZIP 由 Git 忽略。 |
| [docs/](./docs/) | 開發架構、資料契約、產品概念筆記、行銷文案及 README 用圖。 |
| [scripts/](./scripts/) | 供開發時檢查採集資料的離線 Python 工具。 |
| [index.html](./index.html) 及各語系資料夾 | 官網輸出頁：繁體中文在根目錄，其他語系在 `en/`、`id/`、`vi/`、`th/`、`ja/`、`ko/`、`zh-hans/`。由 `scripts/build_site.py` 產生，GitHub Pages 從根目錄發布。 |
| [site/](./site/) | 官網版型與 8 種語系文案（`site/src/`），以及共用的 CSS、JS、圖示與圖片（`site/assets/`）。 |
| `robots.txt`、`sitemap.xml`、`llms.txt`、`.nojekyll` | 搜尋引擎與 AI 引擎的索引設定，以及 GitHub Pages 設定。 |

- [開發架構與串接規格](./docs/開發架構與串接規格.md)整理檔案樹、資料流、函式及備份格式。
- [消費紀錄採集概念筆記](./docs/消費紀錄採集概念筆記.md)記錄產品目的、對帳原則與操作驗收問題。
- [行銷文案](./docs/行銷文案.md)整理商店描述與宣傳圖文案。
- [官網說明](./site/README.md)整理官網的檔案結構、拆分原則、新增語系與本機預覽方式。
- 若此專案已在 GitHub 啟用 Issues，可在儲存庫的 **Issues** 回報問題，附上 Chrome 版本、操作步驟和畫面訊息。請先遮蔽訂單編號、地址、電話、取件碼等個人資料。
