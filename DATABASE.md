# PostgreSQL 實作說明

本文件說明資料庫版。架設時也可以選簡單版：資料存在 SQLite 檔 `shop.db`，不用安裝資料庫，只在店內使用，差異見 [README.md](README.md)。

目前資料庫版本為 **v6**，共 9 張資料表。啟動時自動從舊版升級，不重建資料表，也不重設帳號、訂單與點數。部署設定見 [DEPLOYMENT.md](DEPLOYMENT.md)。

## 版本

| 版本 | 新增內容 | 舊資料的預設值 |
|---|---|---|
| v1 | 帳號、菜單、套餐、訂單、評價、登入狀態、設定、系統狀態 8 張表 | — |
| v2 | `menu.sold_out_date`（今日售完）、`orders.remark`（訂單備註） | 未售完、空字串 |
| v3 | `photos` 表，照片改存資料庫 | 自動匯入本機 `uploads/` 的舊照片 |
| v4 | `settings.slot_capacity`（時段容量，0–200）、`orders.requested_time`（順延前的原選時間）；櫃檯 POS 用的 `orders.source`、`dining`、`pay_method`、`cash_received` | 容量 0（不限制）、來源 `online`、其餘空值 |
| v5 | `orders.request_key`（送單編號）與 `(user_id, request_key)` 唯一索引，避免重複下單 | 空值 |
| v6 | `orders.no_show_at`（標記未取餐的時間，只能出現在已取消的訂單）、`users.no_show_cleared_at`（老闆提早恢復線上點餐的時間） | 空值 |

資料庫升級後，舊版程式看到較新的版本會停止啟動，不會改動資料。需要退回舊版時，依 [CI/CD 操作說明](docs/CI-CD.md)的「部署出問題時」處理。

簡單版的 `shop.db` 有自己的版本號（目前第 2 版，新增的欄位和 v6 相同），啟動時自動補上欄位。升級後的檔案不能用舊程式開啟；更新程式前請先關閉系統並複製一份 `shop.db`。

v3 起正式環境停用預設 demo 登入（登入畫面也不顯示示範帳號）、替換老闆的公開預設密碼，並設定 HTTPS Secure cookie。

## 架構

保留原顧客與老闆前端、API 網址及訂單流程。資料庫版以 PostgreSQL 保存資料；簡單版由 `storage-sqlite.js` 以相同的方法讀寫 `shop.db`，資料表定義在 `database/schema-sqlite.sql`，欄位和 PostgreSQL 版相同。`config.js` 讀取專案資料夾 `.env`，`storage.js` 處理 PostgreSQL 連線、交易及資料對應，`database/schema.sql` 定義建表與各版本的升級。

預設使用獨立的 `breakfast_shop` schema，不會修改 `public` 或其他專案。可透過 `DB_SCHEMA` 指定其他 schema，僅接受小寫英文字母開頭及英數底線，最長 63 字元。

售完日期以台北日期判斷，隔日自動恢復。各時段的剩餘份數由訂單即時加總，不另存欄位，避免和訂單狀態不同步。

## 資料表

| 資料表 | 儲存內容／限制 |
|---|---|
| users | 帳號、角色、點數、第三方身分及加鹽密碼雜湊；帳號不分大小寫唯一，點數不可負數；v6 起含提早恢復線上點餐的時間 |
| menu | 餐點名稱、價格、分類、說明、圖片路徑、上下架、今日售完日期及 JSONB 選項群組 |
| combos | 套餐名稱、價格、圖片路徑、上下架與 JSONB 組合內容 |
| orders | 顧客外鍵、各金額欄位、狀態、預約時間、每日序號、備註及 JSONB 餐點快照／歷程；v4 起含來源、原選取餐時間、內用外帶、付款方式與現金收款（線上訂單下單時存內用外帶，取餐時存付款方式）；v5 起含送單編號；v6 起含標記未取餐的時間 |
| ratings | 訂單與顧客外鍵、餐點參照、0–5 星及留言；同訂單同品項不可重複 |
| sessions | 登入 token、顧客外鍵與到期毫秒，重啟後保留登入狀態 |
| settings | 營業起訖時間、接單開關、點數門檻、時段容量上限，單筆設定 |
| system_state | schema 版本、初始化標記及舊程式各類 ID 計數器 |
| photos | 照片二進位內容、格式與建立時間；檔名隨機，單張 2 MB 以內 |

`orders.user_id → users.id`；`ratings.order_id → orders.id`；`ratings.user_id`、`sessions.user_id → users.id`。

餐點選項、套餐內容和訂單品項保留 JSONB，避免改變原本的客製與歷史快照資料格式；不是每個選項都拆成關聯表。歷史訂單品項不以現行菜單為外鍵，因此刪除菜單不會抹掉過去訂單。

## 交易與一致性

每次 API 操作先取得 PostgreSQL 交易層級 advisory lock，再讀取需要的資料。原本路由的 `save()` 改成標記變更，在整次操作成功後透過參數化 SQL 更新變動資料列並提交。應用內的工作佇列避免非同步操作交錯，共用的資料庫鎖避免同時折抵相同點數或分配相同取餐序號。

發生錯誤會回滾完整交易與丟棄記憶體變更，HTTP 成功回應及事件通知在提交後發送。斷線時回傳錯誤，不會默默改存到本機檔案或示範資料。對外不顯示連線字串及資料庫錯誤 DETAIL。雲端連線使用 TLS 並驗證伺服器憑證。

SSE 訂閱者在單一服務記憶體內，部署先使用一個服務實例。

## 讀取範圍

訂單會一直累積，所以平常的操作不讀全部訂單。設計理由見 [SDD](docs/SDD.md) 設計議題 20。

| 資料 | 什麼時候讀 |
|---|---|
| 今天以後的、還沒結束的、30 天內標記未取餐的訂單 | 每次操作 |
| 帳號、菜單、套餐、登入狀態、設定 | 每次操作 |
| 較早的訂單 | 依編號操作、重複送單檢查、我的訂單（最近 50 筆）、歷史報表明細（最多 500 筆） |
| 評價 | 查看某項餐點的評論（最近 30 則） |
| 本月排行、評價平均、統計與歷史報表的數量和金額 | 由資料庫加總，只取回結果 |

- 每次操作的讀取會用到三個索引：`orders_date_status`（日期）、`orders_open`（還沒結束）、`orders_missed`（未取餐）。後兩個只包含少數訂單，啟動時自動建立；資料表的欄位沒有改變，所以資料庫版本仍是 v6。
- `Storage.load()` 沒有指定範圍時讀取全部資料。搬移資料與補示範菜單的工具要這樣用，才不會漏掉較早的訂單。
- `Storage.save()` 只會刪除登入紀錄、餐點和套餐，沒有讀進來的訂單、評價和帳號不會被當成已刪除。
- 新訂單的編號取「編號計數」和「資料庫裡最大的編號」中較大的，不是用讀到的筆數計算。

## 舊資料匯入

1. 停止舊服務，備份 `shop.db`（簡單版）或 `data.json` 與 `uploads/`（更早的 JSON 版）。
2. 將檔案放在本專案 `server.js` 旁。也可用 `DATA_FILE` 指定 `shop.db`、用 `LEGACY_DATA_FILE` 指定 `data.json`。兩個都有時使用 `shop.db`。
3. 執行 `npm run setup` 選 2 並貼上連線網址，再執行 `npm run db:migrate`。
4. 空資料庫才會讀取舊檔；保留帳號 ID、密碼雜湊、訂單、點數、評價及 session。舊 `options` 轉為選項群組，ID 計數器提升到不低於現存最大 ID。
5. 任一資料違反約束時，整批匯入回滾；修正舊檔後可重試。原檔不修改、不刪除。
6. 已初始化時忽略舊檔，以資料庫為準。重新部署不會清空資料。

目前目錄若沒有舊資料，會加入原始示範資料；其他資料夾的舊檔不會自動搜尋或上傳。`uploads/` 內的舊照片會在啟動時匯入 `photos` 表，原檔保留。

## 設定及操作

```powershell
cd 你下載此儲存庫的資料夾
npm ci
npm run db:check
npm run db:migrate
npm start
```

正式環境將同樣設定加入主機環境變數，不上傳 `.env`。`DATABASE_URL` 是後端機密，不能放進 `public/` 或瀏覽器程式。首次正式初始化請設定 `BOSS_PASSWORD`；原本的 demo 帳號是展示用途，公開上線前需處理。

Neon 的表格介面或 SQL Editor 可查看 `breakfast_shop` schema：

```sql
SELECT id, name, price, available FROM breakfast_shop.menu ORDER BY id;
SELECT id, customer_name, status, total, number FROM breakfast_shop.orders ORDER BY id DESC;
SELECT id, username, role, points FROM breakfast_shop.users ORDER BY id;
```

不要查詢或截圖分享 password_hash、salt、sessions token 等敏感欄位。備份使用 Neon 提供的備份／還原能力或 PostgreSQL `pg_dump`；正式還原應在獨立資料庫驗證後再切換，不可直接用測試清除指令操作正式 schema。

## 驗證

`npm test` 連到這台電腦上的 PostgreSQL，在 `test_breakfast_隨機字串` 建立隔離測試區。測試內容含：註冊登入、權限、菜單套餐與設定、下單、提交後 SSE、接單取號、製作與取餐、點數、評價、營收、同時折抵、取消退款、資料庫約束回滾、服務重啟及舊 JSON 一次性匯入。

另外驗證今日售完重啟後保留、停售單點及相關套餐、訂單備註持久化、歷史營收報表，以及 v1 schema 一路升級到 v6 後資料不重設。v4 另測時段容量（額滿、順延、取消釋放名額、兩張訂單同時搶最後一份）與櫃檯 POS（權限、收款不足、收款金額、不發點數、重啟後付款資料仍在）。v5 另測同一張訂單重複送出只建立一張。v6 另測標記未取餐後的營業額、點數與時段份數、三次後暫停線上點餐，以及資料庫比程式新時停止啟動且不改動資料。

只讀需要的訂單另外用 531 張舊訂單測試：沒有讀進來的訂單、評價和帳號不會遺失，從 `shop.db` 或 `data.json` 搬移後內容相同，各項報表的數字都算到舊訂單，平常的操作只讀 4 張。

測試結束只刪除本次產生的測試 schema。若強制中斷測試導致未清理，可先確認其名稱與用途，再由資料庫管理員清除；不會影響正式 `breakfast_shop`。

測試只准連 `localhost` 或 `127.0.0.1`。`DATABASE_URL` 指向雲端資料庫時，測試會直接停止，不會連線，避免拿正式資料庫來測試。
