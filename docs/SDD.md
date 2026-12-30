# 軟體設計文件(SDD)

- 專案名稱：北寧路早餐店 線上點餐與製作管理系統
- 撰寫日期：2026/10/26
- 發展者：許能翔，陳科宇，林偉翔，江宗衡，簡誌均
- 對應文件：專案需求規格文件（SRD）0.11（2026/12/31）
- 成果影片：[Iteration 1](https://youtu.be/fi60h_EUN3s)、[Iteration 2](https://youtu.be/4qiY5Dn7vMs)、[Iteration 3](https://youtu.be/X7-JgUvkjRE)、[最終版](https://youtu.be/WjKs3dP-P0M)

---

## 版次變更記錄

| 版次 | 變更項目 | 變更日期 |
| --- | -------- | -------- |
| 0.1 | 完成 Iteration 1 MVP | 2026/10/13 |
| 0.2 | Iteration 2 功能與實作說明 | 2026/10/27 |
| 0.3 | Iteration 2：新增歷史訂單與營收報表（FR-15）、今日售完（FR-16）、再點一次（FR-17）、訂單備註（FR-18）的介面、畫面、資料與類別設計 | 2026/11/15 |
| 0.4 | 第 1 節更新 Render＋Neon、第 2／3 節補交易與提交後推播、第 5 節實體資料表及照片、第 6 節 Storage 類別、第 7 節部署及第 8 節新設計決策；保留既有介面、截圖與流程；新增項目統一歸入 Iteration 2 | 2026/11/17 |
| 0.5 | Iteration 3：第 1 節改為 C4 Level 1 系統情境圖與 Level 2 容器圖；新增取餐時段容量上限與額滿自動順延（FR-22）的介面、流程、畫面（UI-12）、資料（schema v4，重複送單防護後為 v5）、類別與設計議題 11；新增櫃檯 POS 點餐（FR-23）的介面、畫面（UI-13）、訂單欄位與設計議題 12、點餐流程圖；新增架設時選擇儲存方式（FR-24）的 SqliteStorage、安裝檔與設計議題 13、列印今日帳單（FR-25）的介面與畫面（UI-14）、使用量限制（NFR-11）與設計議題 14、重複送單防護（FR-26）與設計議題 15；沒有照片的餐點以品名第一個字代替並重拍全部截圖；更新測試紀錄、部署設定與 CI/CD；補上測試文件（TD）與三次成果影片連結 | 2026/12/22 |
| 0.6 | Iteration 3 後的改善：第三方登入改在交易外等待並限時（2.1、2.6、2.7、設計議題 16）、逾時訂單按接單時立即取消（2.5、設計議題 5）、購物車與確認視窗說明付款方式（UI-04）、語法檢查納入網頁裡的程式、測試只准連本機資料庫（7.4） | 2026/12/23 |
| 0.7 | Iteration 3 後的改善：線上點餐選內用或外帶（FR-27）、線上訂單取餐時記錄付款方式（FR-28）的介面（2.3、2.5）、流程（3.1、3.2）、畫面（UI-04～UI-06、UI-14）、資料欄位（5.1、5.3）與設計議題 17；重拍有變動的截圖 | 2026/12/23 |
| 0.8 | Iteration 3 後的改善：未取餐與暫停線上點餐（FR-29）的介面（2.3、2.5、2.6）、流程與狀態（3.2、3.4、3.6）、畫面（UI-04～UI-08、UI-10、UI-14）、資料（schema v6，5.1、5.4）、類別與設計議題 18；資料庫比程式新時說明原因並補上退版步驟（7.1）；新增壓力測試與結果（7.4、設計議題 19）；重拍有變動的截圖 | 2026/12/23 |
| 0.9 | Iteration 3 後的改善：即時通知被拒絕後自動重連、離開頁面時關閉連線、重新接上後補上錯過的變更（2.4、3.5、3.6、設計議題 4）；測試紀錄（7.4） | 2026/12/23 |
| 0.11 | Iteration 3 後的改善：今日帳單切到背景時關閉即時通知，開很多個分頁也不會卡住 POS（2.4、3.5、第 6 節、設計議題 4）；測試紀錄（7.4） | 2026/12/23 |
| 0.12 | Iteration 3 後的改善：每個請求只讀需要的訂單，較早的訂單用到時才查，報表由資料庫加總（2.6、第 5 節、5.4、第 6 節、設計議題 3、19、20）；測試紀錄（7.4）。0.10 沒有使用 | 2026/12/24 |
| 0.13 | 最終版：部署方式改成符合實際的說明，寫明目前由組員手動部署（7.1、7.4），補上最終版成果影片；設計不變 | 2026/12/31 |

---

## 目錄

第 5 節包含完整 SQL 建表定義；JSON 範例保留作為物件格式說明。

1. 系統模型與架構 (System Model / System Architecture)
2. 介面需求與設計 (Interface Requirement and Design)
3. 流程設計 (Process Design)
4. 使用者畫面設計 (User Interface Design)
5. 資料設計 (Data Design)
6. 類別圖設計 (Class Diagram)
7. 實作方案 (Implementation Languages and Platforms)
8. 設計議題 (Design Issue)

---

## 1. 系統模型與架構 (System Model / System Architecture)

目前前後端程式有介面與 API 分工，但由同一個 Node.js 服務提供靜態頁面與 API，屬單一部署服務，不描述為前後端各自獨立部署。

### 1.1 系統情境圖（C4 Level 1）

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/diagrams/c4-context.png" alt="C4 Level 1 系統情境圖">

顧客與老闆是系統的兩種使用者；Google、GitHub OAuth 是選用的外部身分驗證服務。系統不含線上金流、外送平台與簡訊服務。

### 1.2 容器圖（C4 Level 2）

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/diagrams/c4-container.png" alt="C4 Level 2 容器圖">

| 容器 | 技術 | 職責 |
|---|---|---|
| 顧客網頁 Customer Web UI | HTML／CSS／JavaScript（index.html、common.js） | 菜單、購物車、預約取餐（顯示時段剩餘份數）、我的訂單、評價 |
| 老闆後台 Boss Dashboard | HTML／CSS／JavaScript（boss.html、common.js） | 接單與製作清單、餐點與套餐、營業與時段容量設定、統計與歷史報表 |
| 櫃檯 POS | HTML／CSS／JavaScript（pos.html、common.js） | 老闆帳號登入；平板全螢幕點餐、內用外帶、現金找零與行動支付模擬、取餐號碼與收據 |
| 今日帳單 | HTML／CSS／JavaScript（bill.html、common.js） | 老闆帳號登入；當日營業額、付款方式、訂單明細，用 80mm 熱感紙列印 |
| 後端 API 與推播服務 | Node.js 24（server.js、storage.js），部署於 Render Free | REST JSON API、角色權限、訂單規則、點數與時段容量檢查、SSE 即時推播、OAuth 授權碼交換 |
| 雲端資料庫 | Neon PostgreSQL（schema breakfast_shop） | 帳號、登入狀態、菜單、套餐、訂單、評價、營業設定與照片 |

上圖是正式網站的部署方式，今日帳單由老闆後台與櫃檯 POS 開啟，圖上不另外畫出。架設時若選簡單版（FR-24），後端在店裡的電腦執行，雲端資料庫改為同一台電腦上的 SQLite 檔 `shop.db`，沒有顧客點餐頁與第三方登入，其他容器相同。

圖檔原始檔為 `docs/diagrams/c4-diagrams.html`，修改後依檔案開頭的指令重新輸出 PNG。

營業時間、取餐序號與統計以台北時區（Asia/Taipei）計算。

---

## 2. 介面需求與設計 (Interface Requirement and Design)

介面使用者為前端頁面中的模組，介面提供者為 `server.js` 中的模組，連結方式為 HTTP。寫入類請求一律以 `Content-Type: application/json` 送出，身分以 HttpOnly cookie `sid` 辨識。各小節標題註明對應的 SRD 功能需求編號。

### 2.1 帳號與登入（FR-1）

| 介面名稱 | 介面提供者 | 介面使用者 | 連結方式 | 輸入資料 | 輸出資料 | 介面描述 |
| --- | --- | --- | --- | --- | --- | --- |
| 註冊 | 帳號模組 | 顧客頁（登入對話框） | POST /api/register | username、password、name | 使用者資料、Set-Cookie | 帳號 3–20 個英數字或底線、密碼至少 6 字元、暱稱 20 字內；帳號重複回 409 |
| 登入 | 帳號模組 | 顧客頁、老闆後台、櫃檯 POS | POST /api/login | username、password | 使用者資料、Set-Cookie | 建立 7 天 Session；同一來源 IP 對同一帳號 10 分鐘內失敗 5 次回 429 並暫時鎖定 |
| 登出 | 帳號模組 | 顧客頁、老闆後台、櫃檯 POS | POST /api/logout | — | `{ok:true}` | 刪除 Session 並清除 cookie |
| 目前使用者 | 帳號模組 | 顧客頁、老闆後台、櫃檯 POS | GET /api/me | cookie | 使用者資料或 null | 判斷登入狀態與角色 |
| 第三方登入設定 | 帳號模組 | 顧客頁（登入對話框） | GET /api/auth/providers | — | 各提供者是否啟用 | 未設定時按鈕顯示為停用 |
| 第三方登入 | 帳號模組 | 顧客頁 | GET /auth/:provider、GET /auth/:provider/callback | OAuth code、state | 302 轉址回首頁、Set-Cookie | GitHub／Google OAuth 2.0 授權碼流程，以 state cookie 防偽造；向對方查詢時不占用資料庫交易，兩個請求合計最多等 10 秒，沒有取得使用者編號就不建立帳號（設計議題 16） |

### 2.2 菜單與評價（FR-2、FR-8）

| 介面名稱 | 介面提供者 | 介面使用者 | 連結方式 | 輸入資料 | 輸出資料 | 介面描述 |
| --- | --- | --- | --- | --- | --- | --- |
| 取得菜單 | 菜單模組 | 顧客頁、櫃檯 POS `loadMenu()` | GET /api/menu | — | 營業狀態（含 slotCapacity、slotMinutes 與今日各時段已訂份數 slotLoad）、上架餐點（含選項群組）、上架套餐（含各品項選項群組）、評分摘要、本月熱門前 3 名 | 不需登入 |
| 取得評論 | 統計與評價模組 | 顧客頁 `openItem()` | GET /api/ratings/:ref | ref（如 `item:4`、`combo:1`） | 最近 30 則評論，姓名只顯示第一個字 | 品項對話框顯示評論 |

### 2.3 顧客訂單（FR-4～FR-8）

| 介面名稱 | 介面提供者 | 介面使用者 | 連結方式 | 輸入資料 | 輸出資料 | 介面描述 |
| --- | --- | --- | --- | --- | --- | --- |
| 送出訂單 | 訂單模組 | 顧客頁 `review()` | POST /api/orders | items[type, ref, qty, choices 或 parts]、dining（內用／外帶）、pickupTime、usePoints、remark（選填，50 字內）、requestedTime（選填，額滿順延時原本選的時間，需早於 pickupTime）、requestKey（選填，送單編號，32 個十六進位字元） | 訂單（狀態：待接單、number 為 null；順延時含 requestedTime；重送時含 repeated） | 伺服器依選項群組重新計價，檢查營業時間、內用外帶、取餐時間、數量 1–20、點數與時段容量；成功回 201，時段額滿回 409 並附最近可取餐時間；同一位使用者的 requestKey 已有訂單時回 200 與原訂單，不再檢查或建立；暫停線上點餐的顧客回 403，訊息說明原因與恢復時間 |
| 我的訂單 | 訂單模組 | 顧客頁 `loadOrders()` | GET /api/my/orders | — | 最近 50 筆訂單 | 「我的訂單」進度條 |
| 顧客取消 | 訂單模組 | 顧客頁 `cancelOrder()` | POST /api/orders/:id/cancel | 訂單 id | 訂單 | 僅限待接單，退回使用的點數 |
| 評價 | 統計與評價模組 | 顧客頁 `openRate()` | POST /api/orders/:id/rate | ratings[ref, stars 0–5, comment 200 字內] | 訂單（rated 為 true） | 製作完成或已取餐後可評價，每筆訂單一次 |

### 2.4 即時推播（FR-7、FR-9）

| 介面名稱 | 介面提供者 | 介面使用者 | 連結方式 | 輸入資料 | 輸出資料 | 介面描述 |
| --- | --- | --- | --- | --- | --- | --- |
| 事件串流 | 即時推播模組 | common.js `connectEvents()`（顧客頁、老闆後台、櫃檯 POS、今日帳單共用） | GET /api/events（text/event-stream） | cookie | `order`、`me`、`menu` 事件 | 訂單變動推給老闆與該顧客；點數變動推給本人；菜單或設定變動推給所有連線；有設定時段容量時，新訂單、拒絕、取消、逾時取消也送 `menu` 事件讓頁面重算剩餘份數；每 25 秒送心跳。中斷期間的事件不會補送，頁面重新接上後要重新讀取資料；今日帳單在背景時不連線（設計議題 4） |

### 2.5 老闆後台與櫃檯 POS（FR-9～FR-16、FR-22、FR-23、FR-25、FR-28、FR-29）

| 介面名稱 | 介面提供者 | 介面使用者 | 連結方式 | 輸入資料 | 輸出資料 | 介面描述 |
| --- | --- | --- | --- | --- | --- | --- |
| 查詢訂單 | 訂單模組 | 後台、櫃檯 POS `loadOrders()` | GET /api/boss/orders | — | 今日訂單與所有未結束訂單 | 訂單看板資料；POS 只取其中的現場單顯示「今日現場單」 |
| 接單 | 訂單模組 | 後台 `act()` | POST /api/boss/orders/:id/accept | 訂單 id | 訂單（含序號 A01…） | 序號每日重編；取餐時間已過則回 400，並在同一筆交易內取消、退回點數 |
| 拒絕 | 訂單模組 | 後台 `reject()` | POST /api/boss/orders/:id/reject | reason（50 字內） | 訂單 | 拒絕原因顯示給顧客，退回點數 |
| 更新進度 | 訂單模組 | 後台 `setSt()`、`pickUp()`、`pay()` | POST /api/boss/orders/:id/status | status：製作完成或已取餐；payMethod（現金／行動支付，線上訂單改為已取餐時必填） | 訂單 | 只允許「已接單→製作完成→已取餐」；線上訂單於已取餐時記錄付款方式並發放點數，沒有選付款方式回 400 且狀態不變；合計 0 元的訂單與現場單不需要 payMethod，現場單送了也不採用；標記未取餐的訂單當天可以改為已取餐，並再扣一次退回的點數，點數不足或已過當天回 400 |
| 標記未取餐 | 訂單模組 | 後台 `noShow()` | POST /api/boss/orders/:id/no-show | 訂單 id | 訂單（狀態：已取消，含 noShowAt） | 限已接單或製作完成的線上訂單，取餐時間後至少 30 分鐘；退回使用的點數，時段份數不變，通知顧客 |
| 暫停名單 | 帳號模組 | 後台 `loadBlocked()` | GET /api/boss/blocked | — | 顧客 id、姓名、恢復時間、未取餐的訂單日期與號碼 | 只列出目前暫停線上點餐的顧客 |
| 提早恢復 | 帳號模組 | 後台 `unblock()` | POST /api/boss/users/:id/unblock | 顧客 id | 顧客資料 | 記下恢復時間，在那之前的未取餐不再計算；通知顧客的頁面 |
| 櫃檯 POS 點餐 | 訂單模組 | POS「確認收款」按鈕，成功後呼叫 `showReceipt()` | POST /api/pos/orders | items（同線上下單）、remark、dining（內用／外帶）、payMethod（現金／行動支付）、cashReceived、requestKey（選填） | 訂單（status 已接單、number、source pos） | 營業時間內才可結帳；伺服器重新計價；現金收款 0–100000 且不少於合計；直接取號、計入時段份數但不受容量限制；不扣也不發點數；requestKey 已有訂單時回傳原訂單 |
| 老闆取消 | 訂單模組 | 後台 `cancelOrder()` | POST /api/boss/orders/:id/cancel | 訂單 id | 訂單 | 已拒絕、已取消以外皆可取消；退回使用點數並扣回已發點數 |
| 餐點管理 | 菜單模組 | 後台 `editItem()`、`delItem()` | GET、POST /api/boss/menu；PUT、DELETE /api/boss/menu/:id | 名稱、單價、分類、說明、groups、照片、上架狀態 | 餐點 | 選項群組最多 6 組、每組最多 12 個選項、加價 0–500；被套餐使用的餐點不可刪除 |
| 今日售完 | 菜單模組 | 後台 `toggleSoldOut()` | POST /api/boss/menu/:id/soldout | soldOut（true／false） | 餐點（含 soldOutDate） | 寫入或清除今天的台北日期；`/api/menu` 回傳 soldOut 旗標，套餐內任一項售完即整個套餐 soldOut；下單時以 `isSoldOut()` 阻擋 |
| 套餐管理 | 菜單模組 | 後台 `editCombo()`、`delCombo()` | POST /api/boss/combos；PUT、DELETE /api/boss/combos/:id | 名稱、價格、說明、items[ref, qty]、照片、上架狀態 | 套餐 | 套餐內每項數量 1–10 |
| 上傳照片 | 菜單模組 | 後台 `bindPhoto()` | POST /api/boss/upload | dataUrl（前端已縮圖的 base64） | 照片網址 | PNG／JPG／WEBP／GIF，解碼後非空且 2 MB 內，檔名隨機，內容保存 PostgreSQL photos |
| 營業設定 | 設定模組 | 後台 `saveSettings()` | GET、PUT /api/boss/settings | open、close、accepting、pointRate、slotCapacity | 設定 | 打烊需晚於開店；點數門檻 1–1000 元；時段容量 0–200 份（0 為不限制）；回傳內容另含未取餐規則 noShow（wait、days、max），由程式設定，不能修改 |
| 銷售統計 | 統計與評價模組 | 後台 `loadStats()` | GET /api/boss/stats?range=today、month、all | range | 有效訂單數、營業額、客單價、點數折抵、銷售排行、各狀態數、評價分布、bySource（線上／現場的單數與營業額） | 有效訂單為已接單、製作完成、已取餐；各狀態數把未取餐和已取消分開 |
| 歷史報表 | 統計與評價模組 | 後台 `loadHistory()` | GET /api/boss/history?from=YYYY-MM-DD&to=YYYY-MM-DD | from、to | 區間摘要（有效訂單數、營業額、客單價、點數折抵、各狀態數）、每日營業額、訂單明細（最多 500 筆）與是否截斷 | 區間最多 366 天；日期格式錯誤或順序顛倒回 400；各狀態數把未取餐和已取消分開；CSV 由前端 `historyCsv()` 依回傳明細產生 |
| 今日帳單 | 統計與評價模組 | 帳單頁 `load()` | GET /api/boss/daily-bill | — | date、readAt（讀取時間）、printedBy、營業時間、summary（有效訂單、份數、小計、折抵、營業額；各付款方式的單數與金額：cash、mobile 為櫃檯，onlineCash、onlineMobile、onlineUnpaid、onlineUnrecorded、onlineFree 為線上；online 為線上合計，unpicked 為還沒取餐；待接單／已取消／未取餐／已拒絕單數）、items（各餐點份數與金額）、orders（當日全部訂單，依下單順序） | 只含台北時間當天的訂單；有效訂單的定義和銷售統計相同；`payKind()` 把每張有效訂單歸到一種付款方式，七項相加等於營業額；餐點名稱與價格取訂單成立時的內容 |

### 2.6 後端內部介面

| 介面名稱 | 介面提供者 | 介面使用者 | 連結方式 | 輸入資料 | 輸出資料 | 介面描述 |
| --- | --- | --- | --- | --- | --- | --- |
| 選項計價 | 訂單模組 `resolveChoices()` | 送出訂單路由 | 函式呼叫 | 餐點、顧客選擇 | 加價金額、明細文字、整理後選擇 | 驗證必選、單選、複選規則 |
| 建立訂單明細 | 訂單模組 `buildLines()` | 送出訂單、櫃檯 POS 路由 | 函式呼叫 | 品項清單、營業狀態 | 含單價、加價與明細文字的品項 | 檢查上架、售完、數量與選項，依伺服器菜單重新計價；線上與現場共用 |
| 時段份數 | 訂單模組 `slotLoad()` | 菜單與送出訂單路由 | 函式呼叫 | 日期 | 各 15 分鐘時段已訂份數 | 每次由訂單即時加總，已拒絕、已取消不計，未取餐仍計入 |
| 最近可取餐時間 | 訂單模組 `nextOpenTime()` | 送出訂單路由 | 函式呼叫 | 各時段份數、起始時間、份數、打烊時間、上限 | 時間或 null | 以 5 分鐘為單位往後找第一個放得下的時間 |
| 暫停線上點餐 | 帳號模組 `pausedUntil()`、`blockedReason()` | 送出訂單、目前登入者、暫停名單 | 函式呼叫 | 顧客 | 恢復時間、說明文字 | 由訂單的 noShowAt 即時計算：30 天內、最近一次提早恢復之後滿 3 次就暫停；不另外存次數 |
| 查詢第三方身分 | 帳號模組 `readProfile()` | HTTP 入口，進交易前呼叫 | 非同步函式 | code、state、cookie | 使用者編號與暱稱 | 由 `route()` 的 before 參數指定；限時 10 秒、同時最多 20 個；結果交給路由建立帳號與 Session |
| 逾時取消 | 訂單模組 `expireOrders()` | 計時器、接單路由 | 函式呼叫（每 30 秒） | — | — | 取消取餐時間已到的待接單訂單並退點、推播 |
| 存檔 | 資料存取模組 `save()` | 所有寫入路由 | 函式呼叫 | 記憶體中的 db | dirty 變更標記 | save() 僅標記變更；withState() 在交易成功時用 Storage.save() 更新異動列，提交後才回應 |
| 推播 | 即時推播模組 `emitOrder()`、`emitUser()`、`emitMenu()`、`emitSlots()` | 訂單、菜單、設定模組 | 函式呼叫 | 訂單、使用者 | SSE 事件 | 依角色與使用者決定對象；`emitSlots()` 只在有設定時段容量時通知各頁重讀剩餘份數 |
| 資料庫交易 | Storage.transaction() | withState()、初始化、維護工具 | 非同步函式 | client callback | 提交結果或拋錯 | BEGIN、只在這次交易有效的設定（等待上限、search_path、不開平行工作）與 advisory_xact_lock 一次送出；COMMIT／ROLLBACK |
| 讀寫資料 | Storage.load()／save() | withState()、搬移與補菜單的工具 | 非同步函式 | client、recent（選填：今天的日期、未取餐從何時算起）、state、previous | 業務資料 | withState() 會給 recent，只讀今天以後、還沒結束、30 天內標記未取餐的訂單，不讀評價；沒有給就讀全部。save() 僅更新異動資料列，只有登入紀錄、餐點和套餐可以刪除；參數化 SQL |
| 查詢較早的資料 | Queries（兩種版本共用） | 依編號操作訂單、重複送單檢查、我的訂單、菜單、評論、統計、歷史報表 | 非同步函式 | 訂單編號、送單編號、顧客、餐點、日期區間、筆數上限 | 訂單或評價；或由資料庫加總的單數、份數、金額與星等 | 平常沒有讀進來的資料，用到時才查（設計議題 20） |
| 照片保存與讀取 | Storage.putPhoto()／getPhoto() | 上傳路由／靜態服務 | 非同步函式 | 名稱、格式、Buffer | 圖片資料或 URL | 保留 /uploads/ 網址，資料來自 photos |
| 儲存方式選擇 | Config.storageKind() | server.js 啟動、check.js | 函式呼叫 | STORAGE、DATABASE_URL、NODE_ENV | `sqlite` 或 `postgres` | 沒有 STORAGE 但有 DATABASE_URL 時為 postgres；都沒有時提示先設定；舊設定 json 視為 sqlite；正式環境不接受 sqlite |
| 簡單版存取 | SqliteStorage（和 Storage 相同的方法） | withState()、上傳路由、靜態服務 | 非同步函式 | 同 Storage | 同 Storage | 使用 Node.js 內建的 `node:sqlite`；BEGIN IMMEDIATE、COMMIT／ROLLBACK，讀取範圍和 Storage 相同，只寫入異動資料列；照片存在同一個檔案；啟動時依檔案版本補上新欄位，檔案比程式新時停止啟動 |
| 來源與次數限制 | network.js：isLocalNetwork()、clientIp()、RateLimiter | 每個請求、註冊、登入鎖定 | 函式呼叫 | 連線位址、標頭 | 是否允許 | 部署在 Render 時由 `CF-Connecting-IP` 取得來源；讀不到時不計次，避免把所有客人當成同一個來源 |

### 2.7 錯誤回應

所有 API 發生錯誤時回傳 `{ "error": "訊息" }`：400 資料錯誤、401 未登入、403 權限不足、404 找不到、409 帳號重複或取餐時段額滿、413 資料太大（一般請求 64 KB、照片 4 MB）、415 非 JSON、429 登入鎖定或超過使用量限制、500 伺服器錯誤、502 第三方登入失敗、503 同時處理中的請求或等待中的第三方登入太多、504 第三方沒有回應。

### 2.8 健康檢查與設定狀態

GET /healthz 回應服務存活狀態，供 Render 健康檢查使用。/api/auth/providers 的 enabled 表示該提供者已設定金鑰。HTTPS 下 cookie 加上 Secure，session 保存於 PostgreSQL。

---

## 3. 流程設計 (Process Design)

### 3.1 顧客點餐流程（Activity Diagram，對應 OC-01）

```mermaid
flowchart TD
  A(["開啟顧客頁"]) --> B["瀏覽菜單與套餐"]
  B --> C["點選餐點，選擇選項群組與數量"]
  C --> D{"必選群組都選了？"}
  D -- "否" --> C
  D -- "是" --> E["加入購物車<br/>選項不同分列為不同品項"]
  E --> F{"繼續點餐？"}
  F -- "是" --> B
  F -- "否" --> G{"已登入？"}
  G -- "否" --> H["登入、註冊或第三方登入"] --> I
  G -- "是" --> I["選內用或外帶<br/>選擇取餐時間（額滿時段自動順延<br/>到最近有名額的時間）<br/>輸入折抵點數"]
  I --> J["確認視窗核對明細"]
  J --> K["送出訂單"]
  K --> L{"伺服器檢查<br/>是否暫停線上點餐、營業時間、內用外帶、取餐時間、選項、數量、點數、時段容量"}
  L -- "不通過" --> M["顯示錯誤訊息"] --> I
  L -- "通過" --> N["建立訂單：待接單<br/>扣除折抵點數"]
  N --> DB{"資料庫提交成功？"}
  DB -- "否" --> RB["回滾，顯示失敗，不推播成功"]
  DB -- "是" --> O["推播新訂單給老闆<br/>顧客頁顯示等待店家接單"]
  O --> P{"老闆處理"}
  P -- "拒絕" --> Q["已拒絕，退回點數，通知顧客"] --> Z(["結束"])
  P -- "取餐時間到仍未接單" --> R["系統自動取消，退回點數，通知顧客"] --> Z
  P -- "接受" --> S["產生取餐序號，已接單，通知顧客"]
  S --> T["製作完成，通知顧客"]
  T --> U["到櫃檯付款取餐，發放點數"]
  U --> V["顧客評價（選用）"] --> Z
```

### 3.2 老闆接單與出餐流程（Activity Diagram，對應 OC-02）

```mermaid
flowchart TD
  A(["老闆登入 /boss"]) --> B["收到新訂單<br/>提示音與閃爍"]
  B --> C["檢查取餐時間與客製明細"]
  C --> D{"接受？"}
  D -- "否" --> E["填寫拒絕原因"] --> F(["訂單結束"])
  D -- "是" --> G{"取餐時間已過？"}
  G -- "是" --> H["系統拒絕接單並自動取消"] --> F
  G -- "否" --> I["產生序號，移到製作清單<br/>依取餐時間排序"]
  I --> J["製作完成，移到待取餐"]
  J --> O{"顧客來取餐？"}
  O -- "取餐時間過 30 分鐘仍沒來" --> P["線上訂單按「未取餐」<br/>不計營業額，退回點數"]
  P --> Q{"當天才來？"}
  Q -- "否" --> F
  Q -- "是" --> L
  O -- "是" --> K{"線上訂單，而且還要付款？"}
  K -- "是" --> L["按「已取餐」，選現金或行動支付"] --> M["標記已取餐，記錄付款方式"] --> F
  K -- "否：現場單已付過，或點數全額折抵" --> N["按「已取餐」，標記已取餐"] --> F
```

### 3.3 櫃檯 POS 點餐流程（Activity Diagram，對應 OC-05）

```mermaid
flowchart TD
  A(["老闆登入 /pos"]) --> B["點選餐點"]
  B --> C{"有客製選項？"}
  C -- "有" --> D["選擇選項與數量"] --> E["加入目前這一單"]
  C -- "沒有" --> E
  E --> F{"還要加點？"}
  F -- "是" --> B
  F -- "否" --> G["選內用或外帶，按「結帳」"]
  G --> H{"付款方式"}
  H -- "現金" --> I["輸入收款金額，顯示找零"]
  I --> J{"金額足夠？"}
  J -- "否" --> I
  J -- "是" --> K["按「確認收款」"]
  H -- "行動支付（模擬）" --> K
  K --> L{"伺服器檢查<br/>營業時間、售完、選項、收款金額"}
  L -- "不通過" --> M["顯示錯誤訊息，保留這一單"] --> B
  L -- "通過" --> N["建立訂單：已接單<br/>產生取餐號碼"]
  N --> O["推播到後台製作清單，標示「現場」"]
  N --> P["顯示取餐號碼與收據<br/>清空這一單，換下一位"]
```

### 3.4 訂單狀態（State Transition Diagram）

```mermaid
stateDiagram-v2
  [*] --> 待接單 : 顧客送出訂單
  [*] --> 已接單 : 櫃檯 POS 收款，直接取號
  待接單 --> 已接單 : 老闆接受，產生序號
  待接單 --> 已拒絕 : 老闆拒絕，退回點數
  待接單 --> 已取消 : 顧客取消或逾時自動取消，退回點數
  已接單 --> 製作完成 : 老闆標記完成
  已接單 --> 已取消 : 老闆取消或標記未取餐，退回點數
  製作完成 --> 已取餐 : 老闆標記已取餐，線上單記錄付款方式並發放點數
  製作完成 --> 已取消 : 老闆取消或標記未取餐，退回點數
  已取餐 --> 已取消 : 老闆取消，退回點數並扣回已發點數
  已取消 --> 已取餐 : 標記未取餐後，顧客當天來取餐並付款
  已取餐 --> [*]
  已拒絕 --> [*]
  已取消 --> [*]
```

規則說明：

- 顧客只能取消「待接單」；老闆可取消「已拒絕」「已取消」以外的訂單，包含「已取餐」（見設計議題 6）。
- 「已接單」「製作完成」「已取餐」計入銷售統計（有效訂單）。
- 「製作完成」或「已取餐」後顧客可評價一次（見設計議題 6）。
- 待接單訂單距離取餐 10 分鐘內，後台卡片顯示紅色提醒。
- 「未取餐」不是另一個狀態，而是「已取消」加上 `noShowAt`（標記時間）；畫面、統計與帳單都分開顯示（見設計議題 18）。

### 3.5 即時通知流程（Sequence Diagram，對應 FR-7、FR-9、FR-10）

```mermaid
sequenceDiagram
  participant C as 顧客頁
  participant S as server.js
  participant B as 老闆後台
  participant DB as Neon PostgreSQL
  C->>S: GET /api/events 建立 SSE 連線
  B->>S: GET /api/events 建立 SSE 連線
  C->>S: POST /api/orders
  S->>DB: 交易驗證並保存異動
  DB-->>S: COMMIT 成功
  S-->>B: event order 新訂單，提示音與閃爍
  B->>S: POST /api/boss/orders/:id/accept
  S->>DB: 交易驗證並保存異動
  DB-->>S: COMMIT 成功
  S-->>C: event order 已接單，取餐序號 A01
  B->>S: POST /api/boss/orders/:id/status 製作完成
  S->>DB: 交易驗證並保存異動
  DB-->>S: COMMIT 成功
  S-->>C: event order 餐點完成，提示音與瀏覽器通知
  Note over S: 每 30 秒 expireOrders()
  S-->>C: event order 逾時自動取消
  S-->>C: event me 點數已退回
```

離開頁面時關閉連線，按上一頁回來時再接上；今日帳單切到別的分頁時也會關閉，切回來再接上。不管是中途斷線、被拒絕或離開過，重新接上後都會重新讀取資料，並提醒錯過的新訂單和訂單狀態。

### 3.6 例外流程補充

| 情境 | 顧客端 | 老闆端／系統處理 |
|---|---|---|
| 已打烊、暫停接單或取餐時間不合法 | 顯示不可送單／時間錯誤，無成功訂單 | 後端再驗證營業狀態及時間；不僅依賴前端按鈕 |
| 食材用完 | 餐點及受影響套餐顯示今日售完，不能加入或送單 | 老闆標記售完；已放購物車的品項會移除，下單時再次檢查 |
| 時段額滿 | 額滿時段標示「08:15→08:30（額滿順延 15 分）」；確認視窗告知順延後的時間，顧客同意才送出；當天已無名額的時段不能選 | 老闆設定每 15 分鐘的份數上限；伺服器下單時再檢查，同時送單也不會超過上限；拒絕或取消後釋放名額 |
| 現場收款不足 | 櫃檯結帳畫面顯示「還差 N 元」，不能確認收款 | 伺服器再檢查收款金額，不足回 400，不建立訂單 |
| 店家拒單 | 顯示已拒絕與原因，退回已折抵點數 | 老闆填原因並拒絕；變更成功後通知顧客 |
| 顧客取消 | 僅待接單時可取消，顯示已取消 | 訂單不再可接，退回折抵點數 |
| 待接單逾時 | 顯示已取消並收到狀態更新 | 服務運作時定期檢查；過取餐時間不可再接受，按接單時立即取消並退回點數 |
| 老闆取消已取餐訂單 | 顯示已取消 | 退回折抵點數並扣回已發點數，不再列入有效銷售 |
| 顧客沒有來取餐 | 收到通知，訂單顯示未取餐；30 天內滿 3 次時送出按鈕停用，購物車寫明恢復時間 | 過取餐時間 30 分鐘後由老闆標記；伺服器在下單時再檢查一次；當天來時可改回已取餐 |
| 送出後想改餐點 | 目前沒有直接編輯已送訂單功能 | 待接單可取消後重下，其他狀態聯絡店家 |
| 資料庫寫入失敗 | 回傳失敗，不應收到成功通知 | 交易回滾，不改存到本機檔案或假示範資料繼續執行 |
| 網路中斷、送單結果不明 | 提示「請直接再按一次，不會重複下單」，購物車或 POS 目前這一單保留 | 再送時用同一個 requestKey，伺服器回傳已成立的訂單（設計議題 15） |
| 簡單版資料檔損壞或磁碟已滿 | 無法開啟網站或回傳失敗 | 啟動時停止並提示用備份還原，不覆寫原檔；寫入失敗時取消整筆交易，保留上一次成功的資料 |
| 瀏覽器未授權通知或限制音效 | 仍可查看頁面內訂單狀態 | 背景通知與音效依瀏覽器設定 |
| 即時通知中斷，或連線被拒絕（429、503） | 仍可操作頁面；重新接上後補上這段時間的狀態並照常提醒 | 中途斷線由瀏覽器自動重連；被拒絕時由頁面在 3～6 秒後再連，間隔逐次拉長到最多 60 秒 |
| 第三方登入未設定／授權失敗 | 未設定時按鈕停用；授權失敗需重新登入或改用帳密 | 核對平台設定、callback 與金鑰；不將金鑰放進前端 |
| 第三方登入沒有回應 | 10 秒後顯示「沒有回應，請稍後再試」，可改用帳密登入 | 等待期間其他請求照常處理；不建立帳號 |
| Render 免費服務休眠 | 初次開啟需等待喚醒 | 休眠期間計時器、即時推播與逾時檢查暫停，喚醒後恢復 |

## 4. 使用者畫面設計 (User Interface Design)

本節為 SRD「使用者介面分析」UI-01～UI-14 的進階設計。

### 4.1 視覺設計原則

菜單用照片卡片，客人看圖就能點；老闆還沒上傳照片的餐點，先放品名的第一個字，版面不會空一塊。顏色取自店裡賣的東西，三個頁面共用同一份 `style.css`。

| 項目 | 設計 |
| --- | --- |
| 主色 | 煎蛋橘 `#C2410C`：主要按鈕、頂部列、已選選項 |
| 輔色 | 吐司棕 `#92400E`：次要按鈕、分類標題；蛋黃 `#F59E0B`：熱門標籤、星等、鍵盤焦點外框；生菜綠 `#15803D`：成功狀態 |
| 背景與文字 | 奶油白 `#FFF8EC`、焙茶棕 `#3B2314` |
| 字型 | 標題：粉圓體 Huninn；內文：Noto Sans TC；價格數字：Nunito（等寬數字） |
| 元件 | 按鈕圓角 10px、高度至少 44px；客製選項用膠囊狀晶片，和一般按鈕區分；區塊用細框線分開，只有對話框和手機底部購物車列有陰影 |
| 無障礙 | 文字對比度目標為 WCAG AA 4.5:1；鍵盤操作有明顯外框；支援減少動態效果 |
| 響應式 | 820px 以下：菜單卡片改為兩欄、分類列固定在畫面上方、購物車改為底部浮動列（捲到購物車時自動收起，不蓋住送出按鈕）；後台表格改為卡片、分頁列可左右滑動；POS 在直放平板與手機改為上下兩區，「結帳」固定可見 |

### 4.2 顧客端畫面

| 編號 | 畫面 | 說明 |
| --- | --- | --- |
| UI-01 | 登入與註冊 | 帳號密碼登入、註冊切換、GitHub／Google 登入按鈕；錯誤訊息顯示於對話框內 |
| UI-02 | 菜單頁 | 頂部顯示營業狀態；分類列可點選跳到該分類；餐點依分類排成照片卡片，顯示品名、價格、說明、評分與「本月熱門」標籤，沒有照片時放品名的第一個字；整張卡片都可點 |
| UI-03 | 品項與套餐對話框 | 選項群組以晶片按鈕呈現（單選、可不選、複選，加價顯示在選項上）；套餐逐項列出內含餐點的選項；「加入訂單」按鈕即時顯示含加價金額；下方為星等分布與評論 |
| UI-04 | 購物車與確認視窗 | 一頁式購物車：數量加減、內用或外帶（晶片按鈕，預設外帶）、取餐時間（下單後至少 15 分鐘，每 5 分鐘一格）、點數折抵、小計與總計、付款方式說明（取餐時到櫃檯付款）；送出前確認視窗列出明細；訂單備註輸入框（顯示字數，確認視窗一併列出）；確認視窗提醒記得來取餐與暫停規則，暫停線上點餐時購物車上方以紅底說明原因與恢復時間，送出按鈕停用 |
| UI-05 | 我的訂單 | 狀態標籤、進度條、大字取餐序號、取餐時間與內用外帶、拒絕、取消或未取餐的原因；可取消（待接單）或評價；每筆訂單的「再點一次」依目前菜單以 `fitPicks()` 整理選項後加回購物車，略過下架或售完品項並以提示說明（FR-17） |

### 4.3 老闆後台畫面

| 編號 | 畫面 | 說明 |
| --- | --- | --- |
| UI-06 | 訂單看板 | 待接單、製作清單、待取餐、今日已結束；新訂單提示音與閃爍；10 分鐘內未接單顯示紅色提醒；線上訂單在顧客名稱前以標籤標示內用或外帶；線上訂單按「已取餐」先開啟收款視窗，顯示取餐號碼與應收金額，選現金或行動支付後才完成，卡片上會留下付款方式；線上訂單過取餐時間 30 分鐘後多一個紅色「未取餐」按鈕，標記後移到今日已結束，當天可按「顧客來取餐了」補收款 |
| UI-07 | 餐點、套餐與營業設定 | 餐點表單含照片上傳與選項群組編輯（群組名稱、選擇方式、選項與加價）；套餐表單顯示單點合計；設定頁含營業時間、接單開關、點數門檻、時段容量上限，以及「暫停線上點餐的顧客」與「恢復」按鈕 |
| UI-08 | 銷售統計 | 今日／本月／全部切換；營業額、有效訂單數、客單價、點數折抵、各分類銷售排行、各狀態單數（含未取餐）、線上與現場分開的單數與營業額、評價表 |
| UI-09 | 手機版介面 | 顧客頁兩欄卡片菜單、分類列與底部購物車列；後台表格改卡片、分頁列可滑動 |
| UI-10 | 歷史報表 | 日期區間與快捷按鈕（近 7 天、近 30 天、本月、上月）；摘要數字與各狀態單數、每日營業額長條、訂單明細表；右上角匯出 CSV |
| UI-11 | 今日售完 | 後台餐點列「今日售完／恢復供應」按鈕與狀態標籤、套餐「含售完餐點」；顧客菜單品名變灰、價格加刪除線並標示「今日售完」，對話框停用加入 |
| UI-12 | 取餐時段容量 | 購物車取餐時間選單每個時間後面標示「剩 N 份」；額滿或份數不夠時顯示「08:15→08:30（額滿順延 15 分）」，確認視窗以黃底說明原選時間已滿、改成幾點、多等幾分鐘；打烊前都放不下的時間停用；訂單卡片標示「原選 HH:MM，尖峰順延」；後台設定頁新增份數上限欄位與「今日各時段已訂份數」表 |
| UI-13 | 櫃檯 POS `/pos` | 深色頂列（時鐘、收銀員、今日現場單、老闆後台、登出），和其他頁面區分；左側分類分頁與大按鈕餐點，預設顯示全部，客製餐點跳出選項；右側「目前這一單」：內用／外帶、數量加減、備註、合計與結帳；結帳視窗：現金數字鍵盤（也可用實體鍵盤）、快速金額與找零，行動支付顯示應付金額並註明是模擬畫面；成功後大字取餐號碼與可列印收據，紙本收據上的號碼也放大；後台訂單卡以「現場內用／外帶」標籤區分 |
| UI-14 | 今日帳單 `/bill` | 後台訂單頁與 POS「今日現場單」以新分頁開啟；螢幕上顯示和紙本同寬的 80mm 熱感紙，上方是「列印」與「回老闆後台」。紙上只用黑色文字與虛線，由上到下是帳單日期、列印時間、營業時間、列印人、營業額計算、付款方式、餐點份數與訂單明細。付款方式分成櫃檯與線上，下面用粗體列出現金合計；沒有線上訂單時只列一行。不計入營業額的訂單標示「不計」，已取消與未取餐分開列出單數。結尾再印一次列印時間與訂單筆數。`common.js` 的 `rollPaper()` 量內容高度後設定 `@page` 的紙張長度，POS 收據也用同一個函式 |

### 4.4 畫面截圖

以下截圖以示範資料拍攝，全部於 2026/12/23 以目前的程式重拍。系統時間設為早上 07:50，未取餐與暫停線上點餐的四張為 09:00。示範餐點沒有上傳照片，所以顧客菜單顯示品名的第一個字，後台顯示「無照片」。截圖中的 demo 帳號僅用於本機示範，公開網站已停用 demo 登入。

#### UI-01 登入與註冊

以示範帳號畫面為例：帳號密碼登入、切換註冊，下方為 GitHub／Google 登入（未設定時停用）。示範帳號提示只在本機顯示，正式環境不會出現。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-01-login.jpg" alt="登入與註冊對話框">

#### UI-02 菜單頁

頂部為營業狀態；分類列可跳到各分類，餐點以卡片顯示照片、價格、「本月熱門」與平均評分；右側為購物車。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-02-menu.jpg" alt="顧客菜單頁">

#### UI-03 品項與套餐對話框

早八套餐逐項列出火腿蛋堡與奶茶的選項群組；已選選項以煎蛋橘標示，加入按鈕即時顯示含加價金額。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-03-item-options.jpg" alt="套餐選項對話框">

#### UI-04 購物車與確認視窗

購物車含選項明細、內用或外帶、取餐時間、點數折抵與訂單備註（顯示字數）；送出前的確認視窗列出明細、折抵、用餐方式、取餐時間、付款方式與備註。送出時斷線會提示再按一次，不會重複下單（FR-26）。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-04-cart.jpg" alt="購物車">
<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-04-confirm.jpg" alt="確認訂單視窗">
<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-04-resend.jpg" alt="送出時斷線，提示直接再按一次不會重複下單">

30 天內 3 次沒有來取餐時，購物車說明原因與恢復時間，送出按鈕停用（FR-29）。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-04-blocked.jpg" alt="購物車顯示線上點餐暫停到什麼時候，送出按鈕停用" width="360">

#### UI-05 我的訂單

手機版畫面：狀態標籤、進度條、取餐號碼、內用或外帶、訂單備註，以及「取消訂單」「評價餐點」「再點一次」按鈕；當天的訂單寫「今天」，之前的顯示日期。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-05-my-orders.jpg" alt="我的訂單" width="360">

#### UI-06 訂單看板

待接單、製作清單、待取餐三欄；訂單卡顯示客製明細與備註，可接受、拒絕、標記製作完成與已取餐；線上訂單標示內用或外帶，櫃檯點的單標示「現場內用」與付款方式（圖中的 A04）。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-06-boss-orders.jpg" alt="老闆訂單看板">

線上訂單按「已取餐」時，選擇顧客的付款方式才會完成。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-06-pickup-payment.jpg" alt="線上訂單取餐收款視窗" width="360">

過了取餐時間 30 分鐘，線上訂單會出現「未取餐」按鈕（第一張）。標記後當天仍可按「顧客來取餐了」補收款（第二張）。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-06-no-show.jpg" alt="過了取餐時間的訂單卡，出現未取餐按鈕" width="360">
<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-06-late-pickup.jpg" alt="已標記未取餐的訂單卡，有顧客來取餐了按鈕" width="360">

#### UI-07 餐點、套餐與營業設定

餐點列表顯示客製選項群組與狀態；編輯餐點時可設定選項群組名稱、選擇方式、選項與加價。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-07-boss-menu.jpg" alt="餐點管理列表">
<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-07-item-edit.jpg" alt="編輯餐點對話框">

設定頁列出暫停線上點餐的顧客、恢復時間與未取餐的訂單，老闆可以提早恢復。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-07-blocked-customers.jpg" alt="設定頁的暫停線上點餐名單">

#### UI-08 銷售統計

今日／本月／全部切換；有效訂單、營業額、客單價、點數折抵、線上與櫃檯現場的單數和營業額、各分類銷售排行；餐點評價表在頁面下方。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-08-stats.jpg" alt="銷售統計">

#### UI-09 手機版介面

顧客頁改為兩欄卡片，加入餐點後畫面底部出現購物車列；後台表格在窄螢幕改為卡片、分頁列可左右滑動。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-09-mobile-menu.jpg" alt="手機版顧客菜單" width="360">
<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-09-boss-mobile.jpg" alt="手機版後台餐點管理" width="360">

#### UI-10 歷史報表

以近 7 天為例：日期區間與快捷按鈕、摘要數字、每日營業額與訂單明細，右上角匯出 CSV。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-10-history.jpg" alt="歷史訂單與營收報表">

#### UI-11 今日售完

後台將蘿蔔糕標記為今日售完後，狀態改為「今日售完」、按鈕變為「恢復供應」；顧客頁與 POS 同時停售，包含這項餐點的套餐也會一起停售。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-11-boss-soldout.jpg" alt="後台今日售完">

#### UI-12 取餐時段容量

老闆設定每 15 分鐘最多 6 份後，購物車的取餐時間會顯示剩餘份數（圖中 08:45 剩 6 份），名額變動時頁面即時更新。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-12-customer-slots.jpg" alt="顧客購物車取餐時間顯示剩餘份數">

08:15 與 08:30 兩個時段都滿了，所以選 08:15 會順延到 08:45。確認視窗說明改成幾點、多等幾分鐘，顧客按「確認送出」才會下單。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-12-customer-shift.jpg" alt="額滿時段自動順延的確認視窗">

後台設定頁填寫每 15 分鐘的份數上限，旁邊列出今日各時段已訂份數與額滿標示。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-12-boss-slot-capacity.jpg" alt="後台時段容量設定與今日各時段份數">

#### UI-13 櫃檯 POS

以平板寬度 1280×800 模擬櫃檯。左邊點餐，右邊是目前這一單：早八套餐（少冰）$65 與蛋餅（加蛋）$45，共 $110。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-13-pos-order.jpg" alt="櫃檯 POS 點餐畫面">

按「結帳」後選現金，收 $200，畫面顯示找零 $90；數字鍵盤可點按，也能直接用實體鍵盤輸入。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-13-pos-checkout.jpg" alt="櫃檯 POS 現金結帳與找零">

確認收款後顯示取餐號碼 A05 與收據（品項、客製、合計、收款與找零），按「列印收據」只印收據區塊；同時後台製作清單出現標示「現場外帶」的訂單。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-13-pos-receipt.jpg" alt="櫃檯 POS 取餐號碼與收據">

#### UI-14 今日帳單

在本機拍攝，系統時間設為早上 07:59。6 張有效訂單共 $420，等於櫃檯現金 $135、櫃檯行動支付 $65、線上現金 $95、線上行動支付 $65、線上未付款 $60 相加；現金合計 $230 是櫃檯與線上的現金。待接單、已取消與未取餐各 1 單標示「不計」。紙寬 80mm，長度依訂單多寡決定。

<img src="https://raw.githubusercontent.com/AlvinHii/breakfast-ordering-system/main/docs/screenshots/ui-14-daily-bill.jpg" alt="今日帳單：帳單日期、列印時間、營業額、付款方式與訂單明細">

### 4.5 評價顯示

菜單列顯示平均星等與則數，品項對話框顯示星等分布與文字留言；老闆後台目前只顯示評價統計。

---

## 5. 資料設計 (Data Design)

本節對應 FR-19（業務資料保存）與 FR-20（照片保存）。

現行使用 Neon PostgreSQL，預設獨立 schema breakfast_shop。每次 API 取得交易鎖，讀取今天的、還沒結束的和近期未取餐的訂單，較早的訂單與評價用到時才查（設計議題 20）；save() 標記異動，Storage.save() 以參數化 SQL 儲存異動列；完成後提交，再發送通知。資料庫失敗不改存到本機檔案。架設時選簡單版會使用 SQLite，資料表與欄位相同，JSON 欄位存成文字、是非欄位存 0 或 1，見 `database/schema-sqlite.sql` 與設計議題 13。空資料庫可一次性匯入簡單版的 shop.db 或舊的 data.json，轉換 options 為 groups，保留原檔；既有資料不因升級而重設。

### 5.1 資料庫 Schema 與資料實體關係

| 資料表 | 主要資料／約束 |
|---|---|
| users | 帳號不分大小寫唯一、角色、非負點數、加鹽雜湊或第三方身分、老闆提早恢復線上點餐的時間 |
| menu | 餐點、價格、分類、選項 JSONB、今日售完日期 |
| combos | 套餐價格與內容 JSONB |
| orders | 會員關聯、餐點快照、備註、金額、狀態、歷程、每日取餐號碼唯一；來源（線上／櫃檯）、內用外帶、付款方式（現場單點餐時記錄，線上單取餐時記錄）、現金收款、標記未取餐的時間（只能出現在已取消的訂單） |
| ratings | 訂單／會員關聯、星等及文字，同訂單同品項不重複 |
| sessions | 登入憑證、會員關聯及期限 |
| settings | 營業時間、接單開關、點數門檻及取餐時段容量上限 |
| system_state | 資料庫版本、初始化標記及編號計數 |
| photos | 圖片二進位內容、格式、隨機名稱及建立時間 |

選項、套餐內容及歷史訂單快照保留 JSONB，非所有內容均拆成獨立關聯表。歷史訂單不因現行菜單刪除而抹掉品項快照。資料庫版本為 v6（v4 新增 settings.slot_capacity、orders.requested_time，以及櫃檯 POS 用的 orders.source、dining、pay_method、cash_received；v5 新增 orders.request_key 與唯一索引；v6 新增 orders.no_show_at、users.no_show_cleared_at）；線上訂單的內用外帶與付款方式沿用 v4 的 dining、pay_method，不需要升級；只讀需要的訂單所用的兩個索引沒有改變欄位，也不升級；schema.sql 是建表與升級定義，真正資料位於 Neon。

#### 5.1.1 現行實體資料庫關係

```mermaid
erDiagram
  users ||--o{ orders : places
  users ||--o{ sessions : owns
  users ||--o{ ratings : writes
  orders ||--o{ ratings : receives
```

menu、combos、settings、system_state、photos 亦為實體表。menu.photo／combos.photo 是圖片 URL，並未建立 photos 外鍵；ratings.ref、套餐引用與歷史品項亦非全由資料庫外鍵表示。

#### 5.1.2 業務物件關係圖

以下為業務概念模型。OPTION_GROUP、CHOICE、COMBO_ITEM、ORDER_LINE 以 JSONB 內嵌在上層資料表中，圖中的 ref 關係由程式維護，不是資料庫外鍵。

```mermaid
erDiagram
  USER ||--o{ ORDER : places
  USER ||--o{ RATING : writes
  USER ||--o{ SESSION : has
  ORDER ||--|{ ORDER_LINE : contains
  ORDER ||--o{ RATING : receives
  MENU_ITEM ||--o{ OPTION_GROUP : has
  OPTION_GROUP ||--|{ CHOICE : has
  COMBO ||--|{ COMBO_ITEM : contains
  MENU_ITEM ||--o{ COMBO_ITEM : "used in"
  MENU_ITEM ||--o{ ORDER_LINE : "type item"
  COMBO ||--o{ ORDER_LINE : "type combo"

  USER {
    int id PK
    string username
    string name
    string role "boss or customer"
    int points
    string provider "local github google"
    string providerId
    string salt
    string hash
    string createdAt
    string noShowClearedAt "老闆提早恢復點餐的時間，可為空"
  }
  SESSION {
    string sid PK
    int userId FK
    int exp
  }
  MENU_ITEM {
    int id PK
    string name
    int price
    string category
    string desc
    string photo
    bool available
    string soldOutDate "YYYY-MM-DD"
  }
  OPTION_GROUP {
    string name "max 6 per item"
    string type "one maybe many"
  }
  CHOICE {
    string label "max 12 per group"
    int price "0 to 500"
  }
  COMBO {
    int id PK
    string name
    int price
    string desc
    string photo
    bool available
  }
  COMBO_ITEM {
    int ref FK
    int qty "1 to 10"
  }
  ORDER {
    int id PK
    int userId FK
    string customerName
    int subtotal
    int pointsUsed
    int total
    int pointsEarned
    string pickupTime "HH:MM"
    string date "YYYY-MM-DD"
    string status
    string number "A01"
    string remark "訂單備註 50 字內"
    string requestedTime "額滿順延前的原選時間，可為空"
    string source "online 或 pos"
    string dining "內用或外帶，舊的線上單為空"
    string payMethod "現金或行動支付，線上單取餐時記錄"
    int cashReceived "現金收款金額，可為空"
    string requestKey "送單編號，可為空"
    string rejectReason
    string cancelReason
    string noShowAt "標記未取餐的時間，可為空"
    bool rated
    string createdAt
  }
  ORDER_LINE {
    string type "item or combo"
    int ref FK
    string name
    int price "含加價"
    int qty "1 to 20"
    string note
  }
  RATING {
    int id PK
    int orderId FK
    int userId FK
    string ref "item:4 or combo:1"
    int stars "0 to 5"
    string comment
    string createdAt
  }
```

說明：

- `OPTION_GROUP`、`CHOICE`、`COMBO_ITEM` 內嵌於上層物件中，沒有獨立 id。
- `ORDER_LINE` 複製下單當下的品名與含加價單價，之後老闆改價或刪除餐點，舊訂單不受影響。
- 單點的選擇記在 `ORDER_LINE.choices`（群組名稱 → 選項陣列）；套餐記在 `parts`（每個內含品項一組 choices）。
- `RATING.ref` 以「類型:編號」字串同時指向單點或套餐。
- 圖中使用程式內的欄位名稱；資料表欄位為對應的底線寫法，例如 `requestedTime` 存於 `requested_time`、`pickupTime` 存於 `pickup_time`（見 5.4）。
- `settings` 為單一物件：營業時間、接單開關、點數門檻、取餐時段容量上限（slotCapacity，0 為不限制）。

### 5.2 檔案結構

```
breakfast-ordering-system/
├── server.js          後端：HTTP 伺服器、API、SSE、OAuth、逾時檢查、資料存取
├── config.js          環境變數與安全錯誤訊息
├── storage.js         資料庫版：pg 連線池、交易、資料對應及照片；兩種版本共用的查詢
├── storage-sqlite.js  簡單版：讀寫 shop.db（SQLite）
├── network.js         判斷店內網路、取得來源位址、次數限制
├── 安裝.bat           檢查並安裝 Node.js、執行設定、啟動
├── 啟動.bat           每天開啟系統並打開瀏覽器
├── database/          schema.sql、schema-sqlite.sql、setup.js（選擇儲存方式）、check.js、expand-menu.js
├── test/              整合測試（資料庫版、簡單版）、語法檢查、壓力測試、數百張舊訂單的測試資料、在測試裡執行網頁程式的工具、假的登入服務與固定測試時間
├── package.json       Node 版本、依賴及 npm 指令
├── render.yaml        雲端部署設定
├── .env.example       無真實密鑰的設定範例
├── shop.db            簡單版的資料檔，含照片；改用資料庫版且資料庫是空的時候匯入一次
├── data.json、uploads/  舊 JSON 版的資料與照片，還沒有資料時匯入一次
├── public/
│   ├── index.html     顧客點餐頁
│   ├── boss.html      老闆後台
│   ├── pos.html       櫃檯 POS（現場點餐收款）
│   ├── bill.html      今日帳單（列印）
│   ├── common.js      前端共用：api()、calcChoices()、rollPaper()、connectEvents()、toast()、notify()
│   └── style.css      設計系統與全站樣式
├── docs/
│   ├── SRD.md         需求規格
│   ├── SDD.md         本文件
│   ├── CI-CD.md       自動測試與部署設定
│   ├── diagrams/      C4 架構圖與原始檔
│   ├── screenshots/   畫面截圖
│   └── presentation/  報告簡報
├── .github/workflows/ci.yml   GitHub Actions 自動測試
├── README.md          執行說明、需求對照、API 清單
├── DATABASE.md        資料表、交易與舊資料匯入
├── DEPLOYMENT.md      Render 與 Neon 部署設定
├── OAUTH.md           GitHub／Google 登入設定
└── .gitignore
```

### 5.3 JSON 結構

以下為程式內的資料物件格式，也是舊版 data.json 的匯入格式（數字為範例）：

```json
{
  "seq": { "user": 2, "menu": 6, "combo": 1, "order": 0, "rating": 0 },
  "settings": { "open": "06:00", "close": "21:00", "accepting": true, "pointRate": 30, "slotCapacity": 0 },
  "users": [],
  "menu": [],
  "combos": [],
  "orders": [],
  "ratings": [],
  "sessions": {}
}
```

餐點（含選項群組）範例：

```json
{
  "id": 3,
  "name": "火腿蛋吐司",
  "price": 40,
  "category": "漢堡吐司",
  "desc": "火腿、荷包蛋與吐司",
  "groups": [
    { "name": "加料", "type": "many", "choices": [{ "label": "加蛋", "price": 10 }, { "label": "加起司", "price": 10 }] },
    { "name": "吐司", "type": "maybe", "choices": [{ "label": "去邊", "price": 0 }, { "label": "加厚片", "price": 5 }] }
  ],
  "photo": "",
  "available": true
}
```

訂單範例：

```json
{
  "id": 12,
  "source": "online",
  "userId": 2,
  "customerName": "示範同學",
  "items": [
    {
      "type": "item", "ref": 3, "name": "火腿蛋吐司", "price": 55, "qty": 1,
      "note": "加蛋+10、加厚片+5",
      "choices": { "加料": ["加蛋"], "吐司": ["加厚片"] }
    },
    {
      "type": "combo", "ref": 1, "name": "早八套餐", "price": 65, "qty": 1,
      "note": "奶茶：少冰、半糖",
      "parts": [{}, { "冰塊": ["少冰"], "甜度": ["半糖"] }]
    }
  ],
  "remark": "袋子分開裝",
  "dining": "外帶",
  "subtotal": 120,
  "pointsUsed": 5,
  "total": 115,
  "pointsEarned": 0,
  "pickupTime": "07:45",
  "date": "2026-10-26",
  "status": "已接單",
  "number": "A03",
  "rejectReason": "",
  "rated": false,
  "createdAt": "2026-10-25T23:20:11.000Z",
  "history": [
    { "status": "待接單", "at": "2026-10-25T23:20:11.000Z" },
    { "status": "已接單", "at": "2026-10-25T23:21:40.000Z" }
  ]
}
```

取餐後另有 `payMethod`（現金或行動支付；點數全額折抵時沒有），額滿順延的訂單另有 `requestedTime`（原本選的時間），由頁面送出的訂單另有 `requestKey`（送單編號），標記未取餐的訂單狀態為「已取消」並有 `noShowAt`（標記時間）。櫃檯 POS 的現場單欄位相同，差別如下：

```json
{
  "source": "pos",
  "customerName": "現場外帶",
  "status": "已接單",
  "number": "A05",
  "pointsUsed": 0,
  "dining": "外帶",
  "payMethod": "現金",
  "cashReceived": 200
}
```

---

### 5.4 完整 SQL 建表與升級定義

以下為 database/schema.sql 的內容，由 Storage 在獨立 schema 中自動執行。

```sql
-- 由程式在獨立 schema 建表，不修改 public 或其他專案。
CREATE TABLE IF NOT EXISTS system_state (key TEXT PRIMARY KEY, value JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  open_time TEXT NOT NULL CHECK (open_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  close_time TEXT NOT NULL CHECK (close_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  accepting BOOLEAN NOT NULL, point_rate INTEGER NOT NULL CHECK (point_rate BETWEEN 1 AND 1000),
  CHECK (open_time < close_time)
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY CHECK (id > 0), username TEXT NOT NULL, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('boss','customer')),
  points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0), provider TEXT NOT NULL,
  provider_id TEXT, salt TEXT, password_hash TEXT, created_at TIMESTAMPTZ NOT NULL,
  CHECK (provider <> 'local' OR (salt IS NOT NULL AND password_hash IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users(lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_provider_unique ON users(provider, provider_id) WHERE provider_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS menu (
  id INTEGER PRIMARY KEY CHECK (id > 0), name TEXT NOT NULL, price INTEGER NOT NULL CHECK (price > 0),
  category TEXT NOT NULL, description TEXT NOT NULL, photo TEXT NOT NULL DEFAULT '', available BOOLEAN NOT NULL,
  option_groups JSONB NOT NULL CHECK (jsonb_typeof(option_groups) = 'array')
);
CREATE TABLE IF NOT EXISTS combos (
  id INTEGER PRIMARY KEY CHECK (id > 0), name TEXT NOT NULL, price INTEGER NOT NULL CHECK (price > 0),
  description TEXT NOT NULL, photo TEXT NOT NULL DEFAULT '', available BOOLEAN NOT NULL,
  items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array')
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY CHECK (id > 0), user_id INTEGER NOT NULL REFERENCES users(id), customer_name TEXT NOT NULL,
  items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array'),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0), points_used INTEGER NOT NULL CHECK (points_used >= 0),
  total INTEGER NOT NULL CHECK (total >= 0), points_earned INTEGER NOT NULL CHECK (points_earned >= 0),
  pickup_time TEXT NOT NULL CHECK (pickup_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  order_date TEXT NOT NULL CHECK (order_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  status TEXT NOT NULL CHECK (status IN ('待接單','已接單','製作完成','已取餐','已拒絕','已取消')),
  number TEXT, reject_reason TEXT NOT NULL DEFAULT '', cancel_reason TEXT, rated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL, history JSONB NOT NULL CHECK (jsonb_typeof(history) = 'array'),
  CHECK (total = subtotal - points_used), UNIQUE (order_date, number)
);
CREATE INDEX IF NOT EXISTS orders_user_date ON orders(user_id, order_date);
CREATE INDEX IF NOT EXISTS orders_date_status ON orders(order_date, status);
CREATE TABLE IF NOT EXISTS ratings (
  id INTEGER PRIMARY KEY CHECK (id > 0), order_id INTEGER NOT NULL REFERENCES orders(id), user_id INTEGER NOT NULL REFERENCES users(id),
  ref TEXT NOT NULL, stars INTEGER NOT NULL CHECK (stars BETWEEN 0 AND 5), comment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL, UNIQUE (order_id, ref)
);
CREATE INDEX IF NOT EXISTS ratings_ref ON ratings(ref);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

-- v2：新增今日售完與訂單備註欄位；既有 v1 資料不重建。
ALTER TABLE menu ADD COLUMN IF NOT EXISTS sold_out_date TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS remark TEXT NOT NULL DEFAULT '';

-- v3：照片存在雲端資料庫，不依賴部署主機的暫存磁碟。
CREATE TABLE IF NOT EXISTS photos (
  name TEXT PRIMARY KEY CHECK (name ~ '^[a-f0-9]{24}\.(png|jpg|webp|gif)$'),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/png','image/jpeg','image/webp','image/gif')),
  data BYTEA NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 2097152),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- v4：取餐時段容量上限（每 15 分鐘最多幾份，0 表示不限制）；既有資料預設不限制。
-- 額滿時段的訂單順延取餐時，requested_time 記錄顧客原本選的時間。
ALTER TABLE orders ADD COLUMN IF NOT EXISTS requested_time TEXT CHECK (requested_time IS NULL OR requested_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE settings ADD COLUMN IF NOT EXISTS slot_capacity INTEGER NOT NULL DEFAULT 0;
-- 櫃檯 POS 點餐：source 區分線上與現場；內用外帶與付款方式兩種訂單共用，現金收款金額只有現場單有。
ALTER TABLE orders ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'online' CHECK (source IN ('online','pos'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS dining TEXT CHECK (dining IS NULL OR dining IN ('內用','外帶'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pay_method TEXT CHECK (pay_method IS NULL OR pay_method IN ('現金','行動支付'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cash_received INTEGER CHECK (cash_received IS NULL OR cash_received >= 0);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_slot_capacity_range' AND conrelid = 'settings'::regclass) THEN
    ALTER TABLE settings ADD CONSTRAINT settings_slot_capacity_range CHECK (slot_capacity BETWEEN 0 AND 200);
  END IF;
END $$;

-- v5：重複送單防護。request_key 是前端為每張訂單產生的編號，同一人用同一個編號再送時不會建立第二張。
ALTER TABLE orders ADD COLUMN IF NOT EXISTS request_key TEXT CHECK (request_key IS NULL OR request_key ~ '^[a-f0-9]{32}$');
CREATE UNIQUE INDEX IF NOT EXISTS orders_request_key ON orders(user_id, request_key);

-- v6：未取餐。狀態仍是已取消，no_show_at 是老闆標記的時間；no_show_cleared_at 是老闆提早恢復線上點餐的時間，在那之前的次數不再計算。
ALTER TABLE orders ADD COLUMN IF NOT EXISTS no_show_at TIMESTAMPTZ CHECK (no_show_at IS NULL OR status = '已取消');
ALTER TABLE users ADD COLUMN IF NOT EXISTS no_show_cleared_at TIMESTAMPTZ;

-- 平常只讀今天的、還沒結束的和最近未取餐的訂單（storage.js 的 RECENT）。這兩個小索引讓資料庫不用翻過所有舊訂單；沒有改變欄位，所以不升版。
CREATE INDEX IF NOT EXISTS orders_open ON orders(id) WHERE status IN ('待接單','已接單','製作完成');
CREATE INDEX IF NOT EXISTS orders_missed ON orders(no_show_at) WHERE no_show_at IS NOT NULL;
```

## 6. 類別圖設計 (Class Diagram)

本系統以 JavaScript 函式與物件實作，除 `HttpError` 外，現行另有 Queries、Storage、SqliteStorage 與 RateLimiter 類別。以下以 stereotype 表示程式模組：`<<HTML+JS>>` 為前端頁面、`<<JavaScript>>` 為共用腳本、`<<NodeModule>>` 為 `server.js` 內的模組（依職責分組的函式）、`<<entity>>` 為業務資料物件，由 Storage 對應至 PostgreSQL，或由 SqliteStorage 存進 SQLite。

```mermaid
classDiagram
  direction TB

  class IndexPage {
    <<HTML+JS>>
    -data
    -cart
    -me
    -myOrders
    +loadMenu()
    +renderMenu()
    +openItem(type, id)
    +groupsHtml(groups, scope)
    +readPicks(scope)
    +addFromDialog()
    +lineCalc(line)
    +renderCart()
    +review()
    +loadOrders()
    +cancelOrder(id)
    +openRate(id)
    +reorder(id)
    +fitPicks(groups, old, note)
    +openLogin()
  }
  class BossPage {
    <<HTML+JS>>
    -orders
    -menu
    -combos
    +loadOrders()
    +renderOrders()
    +urgency(order)
    +act(id, action, body)
    +pickUp(id)
    +pay(payMethod)
    +overdue(order)
    +noShow(id)
    +loadBlocked()
    +unblock(id)
    +editItem(id)
    +toggleSoldOut(id)
    +addGroupRow(group)
    +readGroupRows()
    +editCombo(id)
    +shrink(file)
    +loadStats()
    +loadHistory()
    +historyCsv()
    +saveSettings(patch)
  }
  class PosPage {
    <<HTML+JS>>
    -menu
    -combos
    -ticket
    -dining
    -orders
    +loadMenu()
    +tapTile(type, id)
    +addLine(line)
    +renderTicket()
    +renderPay()
    +showReceipt(order)
    +newTicket()
    +loadOrders()
  }
  class BillPage {
    <<HTML+JS>>
    -bill
    +load()
    +render()
    +setPrintedAt()
  }
  class Common {
    <<JavaScript>>
    +api(path, options)
    +calcChoices(groups, picked)
    +statusText(order)
    +rollPaper(el)
    +connectEvents(handlers, reload, options)
    +toast(msg, type)
    +notify(title, body)
    +beep(times)
    +esc(s)
  }
  class Server {
    <<NodeModule>>
    -routes
    +route(method, pattern, handler, auth, before)
    +serveStatic(pathname, res)
    +readBody(req)
    +sendJson(res, status, data)
  }
  class AuthModule {
    <<NodeModule>>
    -loginFails
    +hashPassword(pw, salt)
    +checkPassword(user, pw)
    +checkLoginLock(key)
    +recordLoginFail(key)
    +sessionUser(req)
    +startSession(res, user)
    +readProfile(request)
    +noShows(user)
    +pausedUntil(user)
    +blockedReason(user)
    +PROVIDERS
  }
  class MenuModule {
    <<NodeModule>>
    +readItem(body)
    +readGroups(raw)
    +readCombo(body)
  }
  class OrderModule {
    <<NodeModule>>
    +shopState()
    +resolveChoices(item, picked)
    +buildLines(raw, shop)
    +sentBefore(request, requestKey)
    +statusOf(order)
    +slotLoad(date)
    +nextOpenTime(load, from, want, close, cap)
    +nextNumber(date)
    +setStatus(order, status)
    +refund(order, deductEarned)
    +expireOrders()
    +getOrder(request)
  }
  class StatsModule {
    <<NodeModule>>
    +ratingSummary(client)
    +salesBy(client, from, to)
    +summarize(totals)
    +payKind(order)
    +refInfo(ref)
  }
  class EventHub {
    <<NodeModule>>
    -clients
    +emitOrder(order)
    +emitUser(user)
    +emitMenu()
    +emitSlots()
  }
  class DataStore {
    <<NodeModule>>
    -db
    +recentOrders()
    +load()
    +save()
    +seed()
    +nextId(key)
  }
  class Queries {
    <<NodeModule>>
    +orderById(client, id)
    +orderByKey(client, userId, requestKey)
    +ordersOf(client, userId, limit)
    +ordersBetween(client, from, to, limit)
    +ratingsOf(client, ref, limit)
    +ratingTotals(client)
    +orderTotals(client, from, to)
    +itemTotals(client, from, to)
  }
  class Storage {
    <<NodeModule>>
    -pool
    -schema
    +initialize()
    +transaction(action)
    +load(client, recent)
    +save(client, state, previous)
    +putPhoto(client, name, contentType, data)
    +getPhoto(name)
    +ping()
    +close()
  }
  class SqliteStorage {
    <<NodeModule>>
    -file
    -db
    +initialize()
    +transaction(action)
    +load(client, recent)
    +save(client, state, previous)
    +putPhoto(client, name, contentType, data)
    +getPhoto(name)
    +photos()
    +ping()
    +close()
  }
  class Network {
    <<NodeModule>>
    +isLocalNetwork(address)
    +clientIp(req, behindProxy)
  }
  class RateLimiter {
    -limit
    -windowMs
    -seen
    +hit(key)
  }
  class Config {
    <<NodeModule>>
    +storageKind()
    +shopFile()
    +databaseConfig()
    +databaseError(error)
  }
  DataStore --> Storage : PostgreSQL
  DataStore --> SqliteStorage : SQLite
  Queries <|-- Storage
  Queries <|-- SqliteStorage
  AuthModule --> Network : client address
  AuthModule --> RateLimiter : registrations
  Storage ..> Config : configuration

  class HttpError {
    +status
    +message
  }

  class User {
    <<entity>>
    +id
    +username
    +name
    +role
    +points
    +provider
    +noShowClearedAt
  }
  class MenuItem {
    <<entity>>
    +id
    +name
    +price
    +category
    +available
  }
  class OptionGroup {
    <<entity>>
    +name
    +type
  }
  class Choice {
    <<entity>>
    +label
    +price
  }
  class Combo {
    <<entity>>
    +id
    +name
    +price
    +available
  }
  class Order {
    <<entity>>
    +id
    +total
    +pickupTime
    +status
    +number
    +history
    +requestedTime
    +source
    +dining
    +payMethod
    +cashReceived
    +requestKey
    +noShowAt
  }
  class OrderLine {
    <<entity>>
    +type
    +ref
    +price
    +qty
    +note
  }
  class Rating {
    <<entity>>
    +ref
    +stars
    +comment
  }
  class Settings {
    <<entity>>
    +open
    +close
    +accepting
    +pointRate
    +slotCapacity
  }

  IndexPage ..> Common : uses
  BossPage ..> Common : uses
  PosPage ..> Common : uses
  BillPage ..> Common : uses
  Common ..> Server : HTTP and SSE
  Server --> AuthModule
  Server --> MenuModule
  Server --> OrderModule
  Server --> StatsModule
  Server --> EventHub
  Server ..> HttpError : throws
  OrderModule --> EventHub
  MenuModule --> EventHub
  AuthModule --> DataStore
  MenuModule --> DataStore
  OrderModule --> DataStore
  StatsModule --> DataStore
  DataStore "1" o-- "*" User
  DataStore "1" o-- "*" MenuItem
  DataStore "1" o-- "*" Combo
  DataStore "1" o-- "*" Order
  DataStore "1" o-- "*" Rating
  DataStore "1" o-- "1" Settings
  MenuItem "1" *-- "0..6" OptionGroup
  OptionGroup "1" *-- "1..12" Choice
  Combo "*" --> "1..*" MenuItem : contains
  User "1" --> "*" Order : places
  Order "1" *-- "1..*" OrderLine
  Order "1" --> "*" Rating : rated by
```

職責說明：

- **Server**：唯一進入點，依 URL 找到路由，檢查登入與角色（customer／boss／任一登入者），解析 JSON 後呼叫處理函式；需要等外部服務的工作放在 `route()` 的 before，先做完再進資料庫交易；錯誤統一以 `HttpError` 回應。
- **OrderModule**：`buildLines()` 檢查品項並以伺服器菜單計價，線上下單與櫃檯 POS 共用；`sentBefore()` 以送單編號找出已成立的訂單，避免重複建立；`getOrder()` 先找已經讀進來的訂單，沒有才向資料庫查較早的；`resolveChoices()` 驗證選項並計算加價；`slotLoad()` 與 `nextOpenTime()` 計算時段份數與最近可取餐時間；所有狀態變更經過 `setStatus()` 以記錄歷程；`expireOrders()` 由計時器每 30 秒呼叫；`statusOf()` 把標記未取餐的訂單和一般取消分開。
- **StatsModule**：評分摘要、銷售排行、統計與歷史報表的摘要（`summarize()`）與帳單。數量和金額由資料庫依狀態加總，哪些狀態算銷售只寫在 `server.js` 的 `ACTIVE_SALE`；`payKind()` 決定一張有效訂單在帳單上屬於哪一種付款方式。
- **MenuModule**：`readGroups()` 檢查選項群組數量、選擇方式、重複名稱與加價範圍。
- **AuthModule**：密碼雜湊、Session、登入失敗計數與 OAuth；`noShows()` 找出顧客還算數的未取餐訂單，`pausedUntil()` 算出線上點餐暫停到什麼時候。
- **EventHub**：維護 SSE 連線，依角色與使用者決定推播對象。
- **DataStore**：概念性模組，對應 server.js 的 withState()、recentOrders()、load()、save()、seed()、nextId()，不是獨立 class；withState() 平常只讀 recentOrders() 指定的範圍；save() 只標記 dirty，實際寫入由 Storage 或 SqliteStorage 執行。
- **Queries**：storage.js 的 class，Storage 和 SqliteStorage 都繼承它；放平常沒有讀進來的資料要用的查詢，兩種版本使用同一份 SQL。
- **Storage**：實際宣告於 storage.js 的 class，管理 pg Pool、交易、資料載入與差異儲存及照片。
- **SqliteStorage**：storage-sqlite.js 的 class，方法名稱和 Storage 相同，資料與照片存在一個 SQLite 檔；server.js 啟動時依設定建立其中一個。
- **Network、RateLimiter**：network.js，判斷來源是否在店內網路，並限制每個來源的次數；每個 API 請求進入路由前先檢查。
- **Config**：config.js 的設定、儲存方式判斷與不洩密錯誤訊息函式。
- **Common.calcChoices()**：前端以和後端相同的規則即時計算含加價金額，最終金額仍以伺服器計算為準。

---

## 7. 實作方案 (Implementation Languages and Platforms)

- 平台：手機與桌面瀏覽器的響應式網站。
- 前端：保留原生 HTML、CSS、JavaScript、fetch、dialog、EventSource，以及原設計字型與樣式。
- 後端：Node.js 24 以上，HTTP／crypto 等內建模組。資料庫版搭配 pg 套件，以 npm ci 安裝；簡單版使用內建的 node:sqlite，不需要安裝套件。店家點「安裝.bat」與「啟動.bat」，開發時用 npm run setup 與 npm start。
- 服務：Render 執行後端與靜態頁面，Neon 提供 PostgreSQL；SSE、Web Notifications／Audio、scrypt 與 OAuth 沿用既有機制。
- 版本控制：GitHub。功能在分支開發，開 PR 並通過自動測試後合併至 main，Render 部署 main。
- 環境設定：本機 .env 不提交 GitHub，雲端使用 Render Environment；實際密鑰不得出現在文件、前端或 PR。

### 7.1 Render 與 Neon 操作設定（FR-21）

網站使用 Render Free，資料庫沿用 Neon Free，不建立 Render Postgres、不加付費磁碟。

| 欄位 | 設定 |
|---|---|
| 類型 | Web Service（不是 Static Site） |
| Repository | https://github.com/AlvinHii/breakfast-ordering-system |
| Service Name | beining-breakfast |
| Branch | main |
| Auto-Deploy | After CI Checks Pass |
| Runtime | Node |
| Region | Singapore |
| Plan | Free（$0/month） |
| Root Directory | 留白 |
| Build Command | npm ci |
| Start Command | npm start |
| Health Check Path | /healthz |

環境變數：`NODE_VERSION=24.12.0`、`NODE_ENV=production`、`DB_SCHEMA=breakfast_shop`。
`DATABASE_URL` 填 Neon 連線字串，可用池化網址；`BOSS_PASSWORD` 填至少 12 字元的獨立密碼。這兩項由使用者在 Render 直接填入，不提交 GitHub。

公開網址由 Render 的 `RENDER_EXTERNAL_URL` 自動取得，HTTPS cookie 設 Secure。自訂網域另設 `BASE_URL`。

自動建表升級至 v6。資料庫比程式新時，程式會停止啟動並在 Logs 說明原因；要退回舊版時，依 `docs/CI-CD.md` 的「部署出問題時」處理。既有老闆若仍用公開預設 `boss1234`，正式啟動時改用 `BOSS_PASSWORD` 並清除該帳號舊 session；既有自訂密碼不會被每次部署覆寫。公開環境停用 demo/demo1234，顧客自行註冊。

照片保存於 PostgreSQL `photos` 表，每張上限 2 MB，網址仍為 `/uploads/隨機檔名`，重新部署後可讀取。啟動時匯入本機 uploads/ 的舊照片並保留原檔；若本機有尚未匯入的照片，先在本機啟動新版完成匯入。圖片占用 Neon 配額，適合少量課程資料，日後大量圖片再考慮物件儲存。

Render Free 閒置後休眠，下次訪問需等待喚醒。

修改合併到 `main` 後，GitHub Actions 先跑測試，通過後才部署到 Render。Render 已設定檢查通過後自動部署，但目前沒有自動觸發，由組員手動部署；設定步驟與失敗時的排查方式見 `docs/CI-CD.md`。

合併前由 GitHub Actions 執行 `npm run check` 與 `npm test`，用臨時資料庫驗證點餐、交易、照片重啟保存、版本升級及正式登入；測試只准連本機資料庫。


### 7.2 第三方登入平台設定

現有程式支援兩個提供者；取得各平台的 OAuth Client ID 與 Secret，設定於 Render 的環境變數，Secret 不提交 GitHub。

網站首頁：https://beining-breakfast.onrender.com/

#### GitHub

在 https://github.com/settings/applications/new 建立 OAuth App：

- Application name：北寧早餐店
- Homepage URL：https://beining-breakfast.onrender.com/
- Redirect URI：https://beining-breakfast.onrender.com/auth/github/callback
- 不啟用 wildcard matching 或 Device Flow。
- Client ID、Client Secret 分別填入 Render 的 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`。

#### Google

在 Google Cloud 的 Google Auth Platform 設定品牌資訊、受眾及 OAuth Client，類型選 Web application。

- Authorized redirect URI：https://beining-breakfast.onrender.com/auth/google/callback
- Client ID、Client Secret 分別填入 Render 的 `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`。
- 此程式要求 openid、profile，使用識別碼與顯示名稱，不要求信箱或存取儲存庫。

設定完成後，`/api/auth/providers` 對應提供者的 enabled 為 true，登入對話框的按鈕即可使用。

### 7.3 示範菜單與素材

目前已由 6 道單品、1 個套餐擴充為 20 道單品、4 個套餐。老闆可在後台自行增減。剛架設好的網站只有原本的 6 道單品、1 個套餐；執行 `node database/expand-menu.js --apply` 會補上其餘示範餐點，簡單版和資料庫版都適用。不加 `--apply` 只預覽，同名項目會跳過，也不會在每次啟動時自動執行。

### 7.4 測試紀錄

測試案例、效能量測與發現的問題整理在[測試文件](TD.md)。

| 項目 | 內容 |
|---|---|
| PostgreSQL 整合 | commit 2bd4de9；保留歷史報表、今日售完、再點一次、訂單備註 |
| 照片保存與正式部署保護 | commit d3401aa |
| 菜單擴充工具與 OAuth 設定說明 | commit 72f75d9；菜單擴充為 20 道單品、4 個套餐 |
| 自動化整合測試 | `npm test` 80 項通過（7 個主測試＋73 個子測試）；資料庫版使用隔離的 PostgreSQL 測試 schema，簡單版使用暫存資料夾 |
| 儲存方式（Iteration 3） | 簡單版不設定資料庫即可啟動，重啟後訂單、照片仍在；同時送出的現場單號碼不重複；請求失敗時檔案逐字不變；檔案損壞、正式環境、尚未選擇時停止啟動並說明原因；JSON 版搬進簡單版、簡單版搬進 PostgreSQL 後資料一致且原檔不變；設定指令保留其他設定，輸入錯誤不更動，不在畫面回印密碼與連線網址 |
| 店內使用與安裝檔（Iteration 3） | 簡單版首頁轉到 POS，註冊、線上下單、第三方登入回 403；預設從區域網路位址連不到，開放平板後才連得到，沒有老闆密碼時拒絕開放；安裝檔在沒有套件的乾淨資料夾檢查：已有 Node.js、沒有 Node.js、安裝失敗、重複啟動。「沒有 Node.js」以替身程式模擬，尚未在全新的 Windows 電腦與實體平板上測試 |
| 使用量限制（Iteration 3） | 同一來源 1 分鐘內第 601 次起回 429，畫面仍可開啟；過大的請求被拒絕；格式錯誤的網址回 400，網站繼續運作；代理伺服器後方以標頭分辨來源，店內不採用標頭 |
| 今日帳單（Iteration 3） | 未登入 401、顧客 403；只含當天訂單；現金、行動支付、線上相加等於營業額，小計減折抵等於營業額，資料庫版與銷售統計一致；以 Edge 輸出 PDF，10 筆訂單為 80×374mm、31 筆為 80×816mm，都是完整一張；POS 收據為 80×123mm。尚未以實體出單機列印 |
| 取餐時段容量（Iteration 3） | 設定上限與權限、額滿回 409 並告知最近可取餐時間、順延訂單保留原選時間且重啟後仍在、原選時間不合法回 400、取消釋放名額、兩張訂單同時搶最後 1 份只有一張成功、重啟後設定保留、v3→v4 升級預設不限制 |
| 櫃檯 POS（Iteration 3） | 顧客帳號 403；收款不足、未選內用外帶、不支援的付款方式 400；伺服器重新計價（送 price:1 仍以菜單價計）；現金單直接已接單並取號、記錄收款；套餐行動支付單；時段份數增加；顧客的我的訂單看不到現場單；走完製作流程不發點數；統計 bySource；重啟後欄位仍在；v1 升級後舊訂單 source 為 online |
| 重複送單防護（Iteration 3） | 同一張訂單同時送兩次、重新啟動並接單後再送，都只有一張，點數與時段份數只算一次；其他顧客用到相同編號不受影響；編號格式錯誤回 400；POS 收款不足被退回後可再送，成立後再送回傳原單與原號碼；以中繼程式讓伺服器收單後遺失回應，用瀏覽器檢查顧客頁與 POS 的提示，再按一次後仍只有一張 |
| 畫面檢查（Iteration 3） | 以瀏覽器自動走完顧客下單、老闆接單、額滿順延、POS 現金與行動支付結帳，過程沒有程式錯誤；顧客頁與後台檢查電腦與手機寬度，POS 檢查 1280×800、800×1280、390×844 |
| CI/CD（Iteration 3） | GitHub Actions 每次 PR 與 main 更新時以臨時 PostgreSQL 18 執行語法檢查與 `npm test`；main 通過後才部署到 Render |
| 語法檢查（2026/12/23） | `npm run check` 檢查所有 JavaScript 檔案與 public/*.html 裡的程式，本機和 CI 用同一個指令；在 pos.html 放語法錯誤會失敗並指出行數，還原後通過 |
| 第三方登入（2026/12/23） | 以假的登入服務檢查：對方沒有回應時菜單與登入狀態仍立即回應；逾時回 504、同時等待超過 20 個回 503、沒有使用者編號回 502 且不建立帳號；重複登入是同一個帳號。尚未用真的 Google／GitHub 帳號測試 |
| 逾時訂單（2026/12/23） | 把測試時間往後調，取餐時間過了再按接單：回應 400 的同時，資料庫已經是已取消、點數已退回，顧客頁收到通知 |
| 線上訂單內用外帶（2026/12/23） | 沒有選或內容不正確回 400 且不建立訂單；存進資料庫，重送同一張訂單時內容不變；購物車、確認視窗、我的訂單、後台與帳單都會顯示；舊訂單沒有這個值時不出現錯誤文字 |
| 線上訂單付款紀錄（2026/12/23） | 沒有選付款方式回 400，訂單維持製作完成、不發點數；現金、行動支付、未付款、點數全額折抵、沒有紀錄的舊訂單各一張，帳單各項相加等於營業額；現場單的付款方式不會被改掉；簡單版接手的舊線上訂單也能收款取餐 |
| 未取餐與暫停線上點餐（2026/12/23） | 取餐時間後 29 分鐘不能標記、30 分鐘可以；不計營業額、退回點數、時段份數不變；當天可改回已取餐，隔天不行；三次後下單回 403，滿 30 天或老闆恢復後可再下單；`shop.db` 從上一版升級後原有資料不變 |
| 資料庫版本與退版（2026/12/23） | 資料庫比程式新時停止啟動、說明原因、不改資料；用第 5、6 版程式在本機走過升級、改版本號、退版、再升級，訂單與未取餐紀錄都保留。Render 與 Neon 沒有演練 |
| 壓力測試（2026/12/23） | `npm run test:load` 在本機測 10、50、100、200 人：資料量小時 200 人送單最慢 135 ms；5,000 筆訂單時 50 人的中位數要 14 秒（12/24 已改善，見下方）。16 個階段的訂單都沒有遺失或重複，數字與瓶頸見[測試文件](TD.md)第 6.2 節。沒有測 Render、Neon 與簡單版 |
| 即時通知重新連線（2026/12/23） | 用 Edge 檢查：伺服器回 429 或 503 後自動接上並補上漏掉的訂單；後台與 POS 來回切換 20 次，最慢 152 ms；POS 點到一半離開，按上一頁回來這一單還在；伺服器重新啟動後 2.4 秒補上訂單。用程式模擬 200 位來源不同的顧客同時重連，全部成功，最慢 7.1 秒。沒有測正式網站與手機 |
| 今日帳單在背景（2026/12/23） | 用 Edge 從 POS 連開 8 個帳單分頁都不關：修改前第 6 個起打不開，POS 收款 8 秒沒有回應；修改後都打得開，不到 0.1 秒完成收款，背景的帳單不占用連線，切回去會補上新訂單。後台、POS、顧客頁在背景時照常收到通知，後台與顧客頁也有提示音。沒有測正式網站與手機 |
| 只讀需要的訂單（2026/12/24） | 兩種版本都用 531 張舊訂單檢查：搬移、存檔、補示範菜單、重新啟動後，舊訂單、評價和帳號都不變；熱門、評價、統計、歷史報表、我的訂單、重複送單、未取餐次數都算到舊訂單；平常的操作只讀 4 張。另外讓修改前後的程式用同一份隨機資料做一樣的操作，回應、即時通知和最後存下的資料完全相同。已有 5,000 筆訂單時，50 人的中位數從 12.8 秒降到 7 毫秒，200 人從 43.9 秒降到 27 毫秒，做法與數字見[測試文件](TD.md)第 5 節與第 6.2 節。沒有測 Render 與 Neon |
| 測試內容 | 帳密與角色、菜單套餐設定、照片重啟保存、今日售完、提交後 SSE、訂單點數評價、同時折抵與退款、交易回滾、服務重啟、舊檔匯入、資料庫版本升級、正式環境登入保護 |

---

## 8. 設計議題 (Design Issue)

### 議題 1：取餐序號產生時機

- 議題內容(Issue)：取餐序號在顧客送出時產生，還是老闆接單時產生。
- 背景(Context)：Iteration 1 為送出後立即取號（US-04）；Iteration 2 加入老闆接單與拒絕。
- 考量方案(Alternatives)：
  1. 送出時產生序號，被拒絕的序號作廢。
  2. 老闆接單時才產生序號。
- 決策與理由(Decision and Rationale)：採用方案 2（FR-5）。被拒絕或逾時取消的訂單不占用序號，當日序號連續，叫號不會跳號。
- 後果(Consequences)：顧客送出後先看到「訂購成功、等待店家接單」，接單通知時才取得序號。

### 議題 2：客製選項的資料模型

- 議題內容(Issue)：如何表達加料、冰塊、甜度等不同性質的選項。
- 背景(Context)：Iteration 1 只有飲料冰熱的單一下拉選單；Iteration 2 需要可加價、可複選的選項，套餐內的餐點也要能各自選擇（FR-3）。
- 考量方案(Alternatives)：
  1. 每道餐點一份平面選項清單。
  2. 選項群組：每組有選擇方式（one 單選必選、maybe 單選可不選、many 複選），選項可加價。
- 決策與理由(Decision and Rationale)：採用方案 2。三種選擇方式涵蓋冰塊、吐司、加料等情境；套餐直接引用內含餐點的群組，不必另外設定。
- 後果(Consequences)：前端 `calcChoices()` 與後端 `resolveChoices()` 的計價方式必須一致，選擇規則的最終檢查在後端；購物車以「品項＋選擇」判斷是否為同一列；舊資料需在啟動時轉換格式。每道餐點最多 6 組、每組最多 12 個選項，避免畫面過長。

### 議題 3：資料儲存方式

- 議題內容(Issue)：資料存在資料庫還是檔案。
- 背景(Context)：課程時程有限，系統以展示為主，希望組員與老師能直接執行。
- 考量方案(Alternatives)：
  1. 關聯式資料庫（MySQL、PostgreSQL）。
  2. 雲端服務（Firebase）。
  3. 單一 JSON 檔，啟動時載入記憶體。
- 決策與理由(Decision and Rationale)：早期原型採方案 3；Iteration 2 改採方案 1 的 PostgreSQL，由 Neon 託管。理由為跨部署保存資料、支援資料約束及交易，並沿用原 API 與前端物件格式。
- 後果(Consequences)：需要 DATABASE_URL 與 pg 套件；刪除 data.json 不會重設正式資料。請求用共用交易鎖一個接一個處理，SSE 尚未跨實例共享，因此維持單一服務實例。原本每個請求都讀取全部資料，訂單多了會變慢，已改為只讀需要的訂單（議題 20）；歷史報表的訂單明細仍最多列 500 筆，沒有分頁。

### 議題 4：即時通知技術

- 議題內容(Issue)：如何讓老闆即時收單、顧客即時收到狀態變更。
- 背景(Context)：Iteration 1 以 3～4 秒輪詢，有延遲且浪費請求（FR-7、FR-9）。
- 考量方案(Alternatives)：
  1. 繼續輪詢。
  2. WebSocket。
  3. Server-Sent Events。
- 決策與理由(Decision and Rationale)：採用方案 3。通知只需伺服器到瀏覽器的單向傳輸；SSE 用一般 HTTP、Node.js 內建模組即可實作，瀏覽器斷線會自動重連。
- 後果(Consequences)：每個開啟的頁面占用一條連線（今日帳單只在前景時占用）；伺服器每 25 秒送心跳避免被中斷。處理連線的程式集中在 `connectEvents()`，各頁面只要提供「收到事件做什麼」和「重新接上後讀什麼」：
  - 伺服器不補送中斷期間的事件，所以重新接上後一律重新讀取資料。每個頁面多讀 1～3 次，比重新整理頁面少。
  - 連線被拒絕（429 或 503）時，瀏覽器不會再試，由頁面在 3～6 秒後再連，之後每次加倍，最多 30～60 秒。時間有隨機差異，避免大家同時重連。
  - 離開頁面時要關閉連線。瀏覽器會保留上一頁，沒關的連線會用滿每個網站 6 條的上限（簡單版與本機使用 HTTP/1.1），下一頁要等約 50 秒。按上一頁回來時不重新整理頁面，POS「目前這一單」和購物車才不會不見。
  - 今日帳單切到背景時也關閉連線（`pauseInBackground`），切回來再接上。每按一次「列印今日帳單」就多一個分頁，常常沒有關；原本連 POS 一共開到 6 個分頁就會用滿連線，POS 也跟著卡住。後台、POS、顧客頁靠這條連線發出提醒，在背景也不能關。
  - 限制：一直被拒絕時，畫面不會顯示通知已中斷；同一個瀏覽器的後台、POS、顧客頁，加上正在看的帳單合計到 6 個分頁時，仍會用滿連線（[測試文件](TD.md) D-26）。要完全避免，得讓同一個瀏覽器的分頁共用一條連線。

### 議題 5：逾時未接單的處理

- 議題內容(Issue)：老闆一直沒有接單，取餐時間到了怎麼辦。
- 背景(Context)：顧客已扣除折抵點數，訂單卡在「待接單」會讓顧客空等（FR-10）。
- 考量方案(Alternatives)：
  1. 由老闆手動處理。
  2. 伺服器定期檢查並自動取消。
  3. 每次有請求時才檢查。
- 決策與理由(Decision and Rationale)：採用方案 2，每 30 秒檢查一次，另在伺服器啟動與老闆接單時立即檢查。接單時若已超過取餐時間，路由直接回傳 400 而不拋出錯誤，交易才會提交，取消與退點才存得下來。自動取消時退回點數並推播通知顧客；後台在 10 分鐘內未接單時顯示紅色提醒，提醒老闆處理。
- 後果(Consequences)：定時器間隔為 30 秒，Render 休眠期間暫停檢查，喚醒後立即補處理；老闆無法接受取餐時間已過的訂單。

### 議題 6：評價開放時點與已取餐訂單取消

- 議題內容(Issue)：評價要在製作完成還是已取餐後開放；已取餐的訂單能否取消。
- 背景(Context)：SRD 的角色描述寫「取餐後評價」，FR-8 寫「餐點完成後」；FR-6 提到取消已取餐訂單會扣回點數，但狀態圖把已取餐當作終點。
- 考量方案(Alternatives)：
  1. 評價只在已取餐後開放；已取餐不可取消。
  2. 評價在製作完成後即開放；老闆可取消已取餐訂單，用於退款或誤按。
- 決策與理由(Decision and Rationale)：採用方案 2。老闆若忘記按「已取餐」，只在已取餐後開放評價會讓顧客無法評價；可取消已取餐訂單才能處理退款與誤按，並扣回已發點數以避免重複得點。
- 後果(Consequences)：被取消的已取餐訂單不再計入銷售統計；本文件 3.4 狀態圖已加入「已取餐 → 已取消」，SRD 角色描述與 5.2 狀態圖已配合修正。

### 議題 7：價格與點數的信任邊界

- 議題內容(Issue)：訂單金額、加價、取餐時間與點數由誰計算。
- 背景(Context)：前端資料可被竄改，例如修改請求中的價格或選項。
- 考量方案(Alternatives)：
  1. 前端計算後送出總金額。
  2. 前端只送品項、數量與選項名稱，伺服器重新查價並驗證。
- 決策與理由(Decision and Rationale)：採用方案 2（SRD 安全性需求）。伺服器依菜單與選項群組重算單價，檢查營業時間、取餐時間、選項規則、數量 1–20 與點數餘額；前端計算僅供即時顯示。
- 後果(Consequences)：前後端各有一份計價邏輯需同步維護，最終價格與點數以伺服器重新驗證為準。

### 議題 8：登入失敗鎖定的識別方式（回應 NFR-08）

- 議題內容(Issue)：「同一台裝置」要如何識別。
- 背景(Context)：SRD 要求同一台裝置對同一帳號 10 分鐘內失敗 5 次即鎖定 10 分鐘，但未定義裝置識別方式。
- 考量方案(Alternatives)：
  1. 以 cookie 識別裝置。
  2. 以連線來源 IP 加帳號識別。
- 決策與理由(Decision and Rationale)：採用方案 2。攻擊者可以清除 cookie 繞過方案 1；以 IP 加帳號計數不需額外儲存，計數保存在記憶體中。
- 後果(Consequences)：同一網路（同一個對外 IP）的多台裝置會共用計數；伺服器重啟後計數歸零。部署在 Render 時，連線都來自它的代理伺服器，因此改用 Cloudflare 提供的 `CF-Connecting-IP`；在店內直接連線時不採用這個標頭，避免有人冒充其他來源。

### 議題 9：免費部署主機與照片保存

- 議題內容(Issue)：免費主機重新部署後，本機照片可能消失。
- 背景(Context)：需提供全班可開啟的公開網站，且課程專案不採付費方案。
- 考量方案(Alternatives)：
  1. 付費持久磁碟。
  2. 物件儲存。
  3. PostgreSQL BYTEA。
- 決策與理由(Decision and Rationale)：採用方案 3，少量圖片保存於 Neon 的 photos 表，沿用 /uploads/ 網址與 2 MB 上限，避免新增付費磁碟。
- 後果(Consequences)：圖片占用資料庫容量；大量素材時應評估物件儲存。

### 議題 10：資料庫提交與通知順序

- 議題內容(Issue)：不得在資料尚未成功保存時通知顧客已成功。
- 背景(Context)：資料庫 I/O 會失敗，既有同步寫檔路由改成非同步交易。
- 考量方案(Alternatives)：
  1. 路由處理時立即通知。
  2. 先收集事件，交易成功後才發送。
- 決策與理由(Decision and Rationale)：採用方案 2，以 pendingEvents 與 afterCommit 在交易成功後才發送通知或導向回應。
- 後果(Consequences)：回滾時不發成功事件；提交後通知傳送失敗不會撤銷已提交訂單，使用者需可查詢訂單。多實例事件總線尚未實作。

### 議題 11：取餐時段容量的計算方式（回應 FR-22）

- 議題內容(Issue)：尖峰時段訂單太多做不完，需要限制每個時段的量；要決定時段長度、計算單位，以及同時下單時如何避免超賣。
- 背景(Context)：取餐時間以 5 分鐘為單位選擇；老闆只能靠拒單或暫停接單控制產能，顧客送出後才被拒絕體驗不佳。
- 考量方案(Alternatives)：
  1. 以「訂單張數」計算，每 5 分鐘一個時段。
  2. 以「餐點份數」計算，每 15 分鐘一個時段，前端顯示剩餘份數、伺服器在交易鎖內再檢查。
  3. 為每道餐點各自設定製作時間，模擬廚房排程。
- 決策與理由(Decision and Rationale)：採用方案 2。份數比張數更接近實際製作量；15 分鐘時段讓老闆容易估計，也不會因 5 分鐘太細而讓顧客找不到時段。方案 3 需要逐項估時，超出本迭代範圍。檢查沿用既有的 `pg_advisory_xact_lock` 交易鎖，同時下單時依序計算，不會超過上限。
- 後果(Consequences)：套餐 1 個算 1 份，未反映套餐內的實際品項數；預設 0 表示不限制，既有資料與行為不變。剩餘份數由伺服器每次即時計算，不另存欄位，避免與訂單狀態不同步。
- 補充決策（額滿處理）：額滿時不直接擋下，而是自動順延到最近有名額的時間，並在確認視窗告知顧客、經同意才送出；伺服器不自行改時間，而是回 409 告知最近時間，避免顧客不知情就被改時間。訂單以 `requested_time` 欄位保存原選時間，老闆也看得到是尖峰順延的單。

### 議題 12：櫃檯 POS 訂單的處理方式（回應 FR-23）

- 議題內容(Issue)：現場客人在櫃檯點的單要怎麼進系統：要不要走接單流程、算不算時段份數、能不能拿點數。
- 背景(Context)：本系統原本只有線上預約；現場客人口頭點餐不會進製作清單，老闆要同時看兩套單。沒有實體 POS 機，以網頁模擬平板收銀。
- 考量方案(Alternatives)：
  1. 另做一套獨立的現場訂單資料，不和線上單混在一起。
  2. 共用 orders 表與製作清單，以 `source` 欄位區分；現場單建立時直接「已接單」並取號。
- 決策與理由(Decision and Rationale)：採用方案 2。老闆只看一個製作清單，取餐號碼連續不重複；現場單已收款、客人在現場，不需要接單或拒單，也不受時段容量限制，但仍計入份數，讓線上顧客看到的剩餘份數反映廚房真實負擔。現場單沒有會員帳號（user 記為收銀的老闆），所以不扣也不發點數；價格一樣由伺服器依菜單重新計算。
- 後果(Consequences)：統計與 CSV 需區分來源；行動支付目前只是模擬，未串接金流與發票；目前只有老闆角色能用 POS，若要給店員使用需新增權限較小的角色。

### 議題 13：簡單版與資料庫版如何並存（回應 FR-24）

- 議題內容(Issue)：小店不一定有人會設定資料庫，但公開網站需要資料庫。兩種需求要怎麼同時滿足。
- 背景(Context)：Iteration 1、2 初期以 JSON 檔保存，任何人裝好 Node.js 就能執行；改用 PostgreSQL 後資料較安全，但架設時一定要先準備資料庫（見議題 3）。店裡的電腦若開放客人連線，有人惡意大量連線就可能讓點餐系統停擺。
- 考量方案(Alternatives)：
  1. 簡單版沿用 JSON 檔，客人連店內 Wi-Fi 點餐。
  2. 簡單版改用 Node.js 內建的 SQLite，只給店員在店內使用；客人自己點餐一律走雲端的資料庫版。
  3. 安裝檔順便安裝 PostgreSQL 或 SQL Server Express。
- 決策與理由(Decision and Rationale)：採用方案 2。SQLite 不用另外安裝或設定，有交易與欄位約束，資料和照片都在一個檔案裡，備份只要複製一個檔。訂單規則、畫面與 API 只有一份，只把讀寫資料的部分分成 Storage 與 SqliteStorage。客人不能連到店裡的電腦，外人的大量連線就影響不到店裡點餐。方案 1 每次更新都要重寫整個檔案，也沒有欄位約束；方案 3 需要系統管理員權限、背景服務與帳號設定，不適合不熟電腦的店家。
- 後果(Consequences)：簡單版沒有顧客頁、會員點數與評價。資料檔只給一台電腦使用，備份由店家自行複製。平板以未加密的 HTTP 連線，員工用的 Wi-Fi 不能和客人共用。簡單版與雲端版的訂單不會自動同步，要換版本時搬移一次。

### 議題 14：避免大量請求影響其他人（回應 NFR-11）

- 議題內容(Issue)：公開網站任何人都能連線，要怎麼避免單一使用者占用全部資源。
- 背景(Context)：後端是單一 Node.js 程序，請求依序處理。檢查程式時也發現，格式錯誤的網址會讓整個程式停止。
- 考量方案(Alternatives)：
  1. 完全依賴 Render 前方的 Cloudflare。
  2. 在程式內限制每個來源、每個帳號的使用量。
  3. 加入驗證碼服務。
- 決策與理由(Decision and Rationale)：採用方案 2，並保留方案 1 原有的防護。註冊、待接單訂單與即時通知連線的數量只有程式自己知道，外層擋不到。方案 3 需要外部服務，也讓點餐多一個步驟。同一個 Wi-Fi 的客人會算成同一個來源：實測 10 人同時使用不受影響，50 人密集操作時開始有人被擋（見測試文件 6.2）。
- 後果(Consequences)：次數記在記憶體，重新啟動就歸零。這些限制可以擋下單一來源，擋不住很多台電腦同時發動的攻擊。

### 議題 15：網路中斷時如何避免重複下單（回應 FR-26）

- 議題內容(Issue)：顧客按下送出後斷線，畫面沒有收到結果，訂單可能已經成立，也可能沒有。再按一次會不會變成兩張。
- 背景(Context)：手機在店外或通勤途中容易斷線。按鈕在送出期間會停用，只能擋住連按，擋不住「伺服器已收單、回應沒送到」。實測時瀏覽器有時也會自己重送一次。
- 考量方案(Alternatives)：
  1. 伺服器比對內容，短時間內相同餐點視為重複。
  2. 前端為每張訂單產生編號，伺服器以編號認出同一張。
  3. 送單前先向伺服器領取編號。
- 決策與理由(Decision and Rationale)：採用方案 2。方案 1 會誤擋真的要點兩份的人，時間長短也難訂。方案 3 每次送單多一次往返，網路不穩時更容易失敗。伺服器在交易鎖內先查編號再檢查其他規則，所以第一次成立後，即使打烊或時段額滿，再按一次仍會拿到原訂單。資料庫另以 (user_id, request_key) 唯一索引把關；只在同一位使用者內比對，拿到別人的編號也看不到別人的訂單。
- 後果(Consequences)：編號只存在頁面的記憶體，重新整理後再點就是新訂單。斷線後若改了餐點或備註再送，系統視為另一張訂單。沒有附編號的舊頁面照常可以下單，但沒有這項防護。

### 議題 16：第三方登入的等待放在哪裡（回應 FR-1、NFR-11）

- 議題內容(Issue)：登入時要向 Google 或 GitHub 查詢身分，對方回應慢或沒有回應時，會不會影響其他人。
- 背景(Context)：每個請求在一筆資料庫交易內執行，交易一個接一個處理。原本查詢也在交易內，實測對方延遲 8 秒時，讀取菜單從 0.01 秒變成 7.8 秒。
- 考量方案(Alternatives)：
  1. 維持在交易內，只加上逾時。
  2. 先查詢身分，拿到結果再進交易寫入使用者與 Session。
- 決策與理由(Decision and Rationale)：採用方案 2，並加上 10 秒逾時。只加逾時的話，全站仍會停 10 秒。`route()` 可以指定進交易前要做的工作，其他路由不受影響。
- 後果(Consequences)：等待中的登入不受資料庫佇列限制，因此另外限制同時最多 20 個。對方沒有提供使用者編號時不建立帳號；原本會用 `undefined` 當編號，讓遇到這種狀況的人進到同一個帳號。

### 議題 17：線上訂單的付款方式什麼時候記錄

- 議題內容(Issue)：線上訂單的付款方式由顧客下單時選，還是取餐時由店家記錄。
- 背景(Context)：線上訂單到店才付款，系統沒有串接線上金流。原本的今日帳單只列出線上訂單的總額，看不出收了多少現金，和收銀機對不起來（FR-25、FR-28）。
- 考量方案(Alternatives)：
  1. 顧客下單時選擇打算怎麼付。
  2. 老闆把訂單改成「已取餐」時，選擇實際收到的付款方式。
  3. 新增「已付款」狀態，收款和取餐分開記錄。
- 決策與理由(Decision and Rationale)：採用方案 2。收到錢的時候才知道實際怎麼付，帳單才對得起來；店家只多按一下，不增加訂單狀態，也沿用既有的 `pay_method` 欄位，資料庫不必升級。
- 後果(Consequences)：還沒取餐的線上訂單都算未付款。這項功能之前就取餐的訂單沒有紀錄，帳單另列一行，不猜測付款方式。選錯付款方式時目前不能修改；同一張訂單也不能分成現金和行動支付各付一部分。

### 議題 18：沒有來取餐的訂單怎麼記錄（回應 FR-29）

- 議題內容(Issue)：顧客點了餐卻沒有來，原本只能由老闆取消，看不出是誰、發生過幾次；沒有取消的話還會算進營業額。
- 背景(Context)：訂單狀態有資料庫限制，只接受六種。PostgreSQL 可以換掉限制；SQLite 不能直接改，要重建整張訂單表，而評價又關聯到訂單。
- 考量方案(Alternatives)：
  1. 新增「未取餐」狀態，兩種資料庫都修改狀態限制。
  2. 狀態沿用「已取消」，另外用 `no_show_at` 記下標記時間，畫面與報表依這個欄位分開顯示。
  3. 取餐時間過後由系統自動標記。
- 決策與理由(Decision and Rationale)：採用方案 2，由老闆按按鈕標記。兩種資料庫都只要新增欄位；營業額、客單價與付款統計原本就不計已取消的訂單，不必逐一修改。不採用方案 3，因為老闆忙的時候可能忘記按「已取餐」，自動標記會把付過錢的客人算成沒來。次數由訂單即時計算，不另外存計數，所以補取餐後次數會自己減少。
- 後果(Consequences)：顯示狀態的地方都要用 `statusOf()`（伺服器）或 `statusText()`（網頁），否則會顯示成一般取消。時段份數是例外：餐點已經做了，仍然要算。次數以帳號計算，擋不住重新註冊的人。資料庫升到 v6、簡單版資料檔升到第 2 版後，舊程式不能直接使用，退版步驟見 `docs/CI-CD.md`。

### 議題 19：壓力測試怎麼做才不會影響正式網站

- 議題內容(Issue)：要知道人變多時系統哪裡先出問題，又不能動到 Render 上的網站和 Neon 的資料。
- 背景(Context)：每個來源每分鐘最多 600 次請求，測試程式都在同一台電腦，很快就會被擋。訂單要先登入才能送，老闆也要同時接單，測完還要核對資料庫。
- 考量方案(Alternatives)：
  1. 使用現成的壓力測試工具，指定網址執行。
  2. 自己寫測試程式，伺服器與臨時資料庫都由它啟動。
  3. 測試時暫時關掉次數限制。
- 決策與理由(Decision and Rationale)：採用方案 2。程式不接受網址，也拒絕連到其他電腦的資料庫，不會誤測正式網站；送單、即時通知、老闆接單和事後核對可以寫在一起，不增加套件。不採用方案 3，因為關掉限制後，測到的就不是實際上線的程式；改用不同的來源位址，並另外測一次同一個來源。
- 後果(Consequences)：伺服器、資料庫和測試程式共用一台電腦，數字只能用來比較不同情況，不能當成 Render 的承受人數。測試找到四個瓶頸：每次請求都讀取全部訂單、時段份數變動時所有網頁同時重新讀菜單、同一個網路共用次數限制、即時通知被拒絕後不會重連。第一項（議題 20）和最後一項（議題 4）已改善，其餘兩項尚未修改。

### 議題 20：訂單越來越多時，每個請求要讀多少資料

- 議題內容(Issue)：原本每個請求都把所有訂單和評價讀進記憶體再處理，訂單累積到數千筆後，看菜單、送單都要等很久。
- 背景(Context)：請求一個接一個處理，一個變慢，後面的都要跟著等。一天 50 張的話，大約 100 天就有 5,000 筆；這時光是讀一次菜單就要 0.2 秒，50 人同時使用的中位數超過 10 秒。但排行、評價、我的訂單、重複送單、未取餐次數、統計和歷史報表都會用到較早的訂單，結果不能改變。
- 考量方案(Alternatives)：
  1. 平常只讀今天以後的、還沒結束的、30 天內標記未取餐的訂單。較早的訂單和評價用到時才查，報表的數量和金額由資料庫加總。
  2. 啟動時把所有訂單讀進記憶體並一直留著，之後只寫入有變動的資料。
  3. 把較早的訂單搬到另一張資料表。
- 決策與理由(Decision and Rationale)：採用方案 1。大部分路由不用改，資料表的欄位也不變，出問題時可以直接退回上一版程式。方案 2 讀取最少，但 Render 更新版本時新舊程式會短暫同時執行，記憶體裡的資料可能過期，存檔時會蓋掉另一個程式剛寫入的訂單或點數。方案 3 要升級資料庫，統計和依編號查詢都得查兩張表。
- 後果(Consequences)：
  - 忘記指定範圍時會讀取全部，只是比較慢，不會漏資料；搬移資料和補菜單的工具就是這樣用。
  - 以後新增的功能如果要用到較早的訂單，必須另外查詢，不能只看 `db.orders`。
  - `Storage.save()` 不能刪除訂單、評價和帳號，否則沒有讀進來的會被當成已刪除。新編號取編號計數和資料庫最大編號中較大的，不用讀到的筆數計算。
  - 讀菜單多了兩次加總。完全沒有舊訂單時每次多約 1 毫秒，累積約 25 筆後就比原本快。
  - 帳號、登入紀錄和一直沒有按完成的訂單，每次仍然會讀取。
  - 量測結果見[測試文件](TD.md)第 6.2 節。時段份數變動時所有網頁重新讀菜單（D-22）、同一個網路共用次數限制（D-23）仍然存在。
