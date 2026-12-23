# 出貨資料工作台

獨立前端部署在 GitHub Pages，Apps Script 以試算表資料為準，提供讀取、新增、編輯和 Google 文件產生功能。工作台可切換 `066`、`067` 兩個試算表分頁；`067` 沿用既有欄位，`066` 另外讀取 J、Q 欄。

| 試算表欄位 | 欄名 | 網頁欄位 key |
| --- | --- | --- |
| A | 客戶採購單號 | `po` |
| C | 棧板號碼 | `pallet` |
| E | 物料說明 | `description` |
| F | SKU | `sku` |
| G | 客戶品號 | `customerSku` |
| H | 箱號開始 | `cartonStart` |
| I | 箱號結束 | `cartonEnd` |
| M | 單材積 | `volume` |
| N | 單毛重 | `grossWeight` |
| P | 支數 | `quantity` |
| Q | 包裝方式（066 填 `66`） | `packageMethod`（僅 066） |
| R | 棧板 ID（填 `1`、`2` 或 `1,2`） | `palletId` |
| J | 裝箱數量 | `packingQuantity`（僅 066） |

B、D、K、L、O 欄目前不輸出到文件；POV 改由列印資訊輸入框填寫。PART NUMBER 使用 G 欄客戶品號，D 欄料號不列印。

## 架構與資料流程

1. 使用者在 GitHub Pages 開啟 `index.html`，輸入 Apps Script Web App 網址。
2. 前端透過 JSONP 呼叫 Apps Script `list`，讀取工作台選定的 `066` 或 `067` 分頁並顯示對應欄位。搜尋在瀏覽器端進行。
3. 新增和編輯時，Apps Script 只更新目前分頁所需欄位；`067` 維持 A、C、E、F、G、H、I、M、N、P、R 欄，`066` 另外更新 J、Q 欄。
4. 在列印資訊輸入 DATE、POV、總箱號、總棧板號及總材積。勾選資料後可選擇兩種輸出：
   - 「下載正側麥」：每棧板產生 PALLET ID 1、2 各一頁（每組兩頁）。
   - 「下載板條明細」：在 `066` 分頁檢查 Q=66 並使用 066 範本；在 `067` 分頁使用 067 範本，每個棧板輸出一頁。
   兩種模式都建立 Google 文件並顯示連結，不自動匯出 Word/PDF。背景每次送出 10 個棧板組，畫面顯示整體進度；分段不限制一次選取的棧板數。按鈕旁的數字代表目前選取的棧板組數。
5. R=`1` 將該列放在 ID 1 頁並顯示 H 箱號；R=`2` 放在 ID 2 頁並顯示 I 箱號。R=`1,2` 且 H、I 不同時，該明細分別放在兩頁；H、I 相同時必須在 R 明確選 `1` 或 `2`。每頁 G/W 為該頁明細 N 欄加總。
6. 日期、POV、總箱號、總棧板號、總材積在產生前輸入，會套用到本次所有頁面。日期輸出格式為 `16-Nov-26`。

若 C 欄是數字範圍，例如 `1-4`，而 H/I 是連續箱號 `1` 到 `8`，程式會依序展開成四個棧板：`1` 配箱 `1-2`、`2` 配 `3-4`、`3` 配 `5-6`、`4` 配 `7-8`。C 範圍有 N 個棧板時，H 到 I 必須剛好包含 2N 個連續箱號，否則會提示該列範圍不相符。

## 文件範本格式

在既有 Google 文件範本中保留固定地址、公司資訊、版面與表格欄位。在對應的抬頭儲存格加入下列標記；明細表中保留一列「明細範本列」，放入所列明細標記。程式會複製該列並依資料填值，其他欄位位置不變。

| 範本標記 | 對應欄位 |
| --- | --- |
| `{{po}}` | 客戶採購單號 |
| `{{pallet}}` | 棧板號碼 |
| `{{total_pallets}}` | 使用者輸入的總棧板號 |
| `{{pallet_id}}` | 本頁棧板 ID（1 或 2） |
| `{{date}}` | 使用者輸入日期，格式 `日-MMM-年末兩碼` |
| `{{pov}}` | 使用者輸入的 POV |
| `{{total_cartons}}` | 使用者輸入的總箱號 |
| `{{gross_total}}` | 本頁單毛重 N 欄加總 |
| `{{total_volume}}` | 使用者輸入的總材積 |
| `{{carton_no}}` | 明細列的箱號；放在 `CARTON NO` 欄 |
| `{{part_number}}` | 明細列客戶品號 G |
| `{{sku}}` | 明細列 SKU F |
| `{{description}}` | 明細列物料說明 E |
| `{{quantity}}` | 明細列支數 P |
| `{{gross_weight}}` | 明細列單毛重 N |

固定 CONSIGNEE、SHIPPER、REFERENCE（留白）及 Made in TAIWAN 不需設標記。每頁的明細範本列至少要包含 `{{carton_no}}`，且其他明細標記需放在對應欄格中。

### 板條列印範本

板條列印有兩份 Google 文件範本。`067` 分頁沿用既有 067 標記與讀取欄位。`066` 分頁使用 066 範本，抬頭放 `{{po}}`、`{{pallet}}`；明細列放 `{{sku}}`（F 欄 OE 號）、`{{part_number}}`（G 欄客戶品號）、`{{packing_quantity}}`（J 欄裝箱數量）、`{{pcs}}`（P 欄支數）、`{{gross_weight}}`（N 欄單毛重）。066 範本保留一列含 `{{packing_quantity}}` 的明細範本列；板條明細不需要填列印資訊中的總材積。

## 設定與部署

### 1. 設定 Google Apps Script

1. 開啟目標試算表，確認有 `066`、`067` 兩個分頁，標題在第 1 列、資料從第 2 列開始；R 欄為棧板 ID，值填 `1`、`2` 或 `1,2`。
2. 透過「擴充功能 → Apps Script」建立 Apps Script 專案，把本專案的 `Code.gs` 貼入編輯器。
3. `SPREADSHEET_ID`、`TEMPLATE_DOC_ID`、`SLAT_066_TEMPLATE_DOC_ID`、`SLAT_067_TEMPLATE_DOC_ID` 及分頁名稱 `066`、`067` 已依你提供的資訊填入。可選擇設定 `OUTPUT_FOLDER_ID`。
   - ID 是 Google 網址中 `/d/` 後面的字串，例如試算表網址 `/spreadsheets/d/{ID}/edit`、文件網址 `/document/d/{ID}/edit`。
4. 儲存後，可在編輯器執行 `testConnection`，第一次須授權試算表和 Drive 存取。
5. 選「部署 → 新增部署 → 網頁應用程式」；執行身分選「我」，存取權限依組織政策設定。複製以 `/exec` 結尾的網址。
6. 若更新 Apps Script 程式，請在「部署 → 管理部署」編輯部署並選新版，才能讓 `/exec` 使用新程式。

### 2. 發佈到 GitHub Pages

1. 將 `index.html`、`styles.css`、`batch.css`、`app.js`、`README.md` 放入 GitHub repository 根目錄（`Code.gs` 可留在 repo 作版本備份）。
2. 在 GitHub repository 的「Settings → Pages」選擇部署來源分支及根目錄，儲存。
3. 開啟 GitHub Pages 網址，輸入 Apps Script `/exec` 網址並連線。

## 需要提供/確認的設定

- 試算表 ID、工作表名稱，以及標題是否確定在第 1 列。
- Google 文件範本需依上述標記加入抬頭與明細範本列；固定地址與版面文字保留原樣。
- 產出格式為可編輯的 Google 文件；目前不會自動匯出 Word 或 PDF。
- 搜尋目前涵蓋頁面已載入的所有列；新增、編輯與多筆文件產生已包含。刪除功能刻意未加入初版，避免不慎刪除試算表資料。

## 存取與資料注意事項

目前前端以 JSONP 避開 GitHub Pages 到 Apps Script 的瀏覽器跨來源限制。Apps Script 網頁應用程式若開放「任何人」，網址持有人可以讀取、新增及編輯該 Apps Script 執行者有權限操作的資料。請只對信任的使用者分享連結，並確認組織政策允許此部署方式；若資料不適合透過公開 Web App 存取，應改採需登入與身分驗證的架構。不要把機密或個人敏感資料放在公開 repository。

