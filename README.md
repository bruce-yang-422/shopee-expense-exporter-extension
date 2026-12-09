<p align="center">
  <img src="./browser-extension/assets/brand/logo.svg" width="144" height="144" alt="購物袋、發票與匯出箭頭組成的專案標誌">
</p>

# 蝦皮消費紀錄匯出小工具

![GitHub](https://img.shields.io/badge/GitHub-Repository-181717?style=flat-square&logo=github)
![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-4285F4?style=flat-square&logo=googlechrome&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-EE4D2D?style=flat-square)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![IndexedDB](https://img.shields.io/badge/Storage-IndexedDB-4B5563?style=flat-square)

把蝦皮台灣買家端的購買紀錄整理成可搜尋、可下載的本機帳本，方便日常記帳及核對信用卡帳單、銀行扣款。你可以查到一筆訂單買了哪些商品、實際付了多少，再將明細匯出為 CSV。

## 安裝

1. 下載此專案原始碼並解壓縮。
2. 在 Chrome 開啟 `chrome://extensions/`，啟用右上角的「開發人員模式」。
3. 點選「載入未封裝項目」，選擇 `browser-extension/`。若依開發規格另外準備了 `browser-extension/dist/`，也可選該資料夾。
4. 從 Chrome 工具列的擴充功能選單開啟「蝦皮消費紀錄採集」。

擴充功能可直接載入。離線診斷腳本位於 `scripts/`，日常使用只需 Chrome。

## 開始使用

1. **找訂單**。登入蝦皮台灣並開啟「我的購買」的「全部」分頁，再從擴充功能按「掃描購買清單」。達到單輪上限可按「繼續掃描」。掃完整份清單後，日後可按「找新訂單」。預設每輪最多查看 50 筆，可在進階設定調整或關閉上限。
2. **補明細**。按「補齊明細」，工具會依已保存的訂單逐筆開啟明細頁。停下來後可從待補明細繼續，已存明細預設略過。
3. **查帳與下載**。按「開啟管理後台」。用上方篩選列查詢，在「總覽統計」查看消費趨勢與最高金額訂單、月份，在左側第二項「訂單明細」查看商品規格、實付金額及可取得的付款方式與發票號碼。按「下載對帳 CSV」可匯出已取得明細的訂單，每項商品一列。前 3 欄是訂單編號、訂單日期和訂單狀態。「實付金額（可加總）」每單只填一次，請依幣別加總。

管理後台預設顯示台灣時間的當月，可多選月份。「有效訂單」涵蓋待出貨、待收貨、已送達及訂單已完成。消費合計按整筆訂單的實付金額加總，同一筆訂單即使有多件商品也只算一次。只掃到清單的訂單會標示「資料不完整」，補齊明細後才納入統計與匯出。

「訂單明細」以一筆訂單一張卡片顯示商品、規格、數量及單價。點訂單編號可查看付款資訊、發票與全部包裹，按 `Esc` 返回列表。

## 備份與還原

在管理後台左側選擇「備份與還原」。

| 檔案 | 用途 |
| --- | --- |
| 訂單備份 JSON | 保存全部已取得明細的訂單，含識別碼、商品規格、狀態代碼和包裹費用。匯入時依訂單 ID 合併，保留較新的紀錄。 |
| 偏好設定 JSON | 保存深色、淺色或隨系統外觀，以及掃描上限的開關和筆數。 |

待補明細佇列和採集進度留在原瀏覽器。換機或重裝請保留訂單備份 JSON 和偏好設定 JSON。對帳 CSV 用於試算表查帳、加總及製作樞紐分析表。

## 資料存放

訂單以 IndexedDB 存在目前的瀏覽器設定檔，外觀與掃描偏好使用 Chrome 擴充功能的本機儲存。工具從已登入的蝦皮購買頁取得資料，沒有雲端同步設定。訂單匯出檔可能包含購買明細及發票號碼，請妥善保管。

## 開發與問題回報

- [開發架構與串接規格](./docs/開發架構與串接規格.md)整理檔案樹、資料流、函式及備份格式。
- [消費紀錄採集概念筆記](./docs/消費紀錄採集概念筆記.md)記錄產品目的、對帳原則與操作驗收問題。
- 若此專案已在 GitHub 啟用 Issues，可在儲存庫的 **Issues** 回報問題，附上 Chrome 版本、操作步驟和畫面訊息。請先遮蔽訂單編號、地址、電話、取件碼等個人資料。
