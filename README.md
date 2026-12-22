# 北寧路早餐店系統

早餐店的線上點餐網站，軟體工程課程專案。顧客用手機點餐、選取餐時間；老闆在後台接單、排製作順序；現場客人由老闆用櫃檯 POS 頁點餐收款，三邊的訂單都進同一張製作清單。

- 公開網站：https://beining-breakfast.onrender.com/ （免費主機閒置會休眠，第一次開啟要等一下）
- 需求規格：[docs/SRD.md](docs/SRD.md)　設計文件：[docs/SDD.md](docs/SDD.md)　報告簡報：[docs/presentation](docs/presentation)
- Iteration 3 新增：取餐時段容量上限與額滿順延、櫃檯 POS、架設時選擇儲存方式、列印今日帳單、GitHub Actions 自動測試後才部署

架設時可以選擇兩種版本：

| | 簡單版 | 資料庫版 |
|---|---|---|
| 適合 | 只在店內使用的小店 | 公開上線（正式網站用這個，搭配 Neon） |
| 需要準備 | 一台 Windows 電腦 | Node.js 24 以上、PostgreSQL |
| 資料位置 | 這台電腦的 `shop.db`（SQLite，內建在 Node.js） | PostgreSQL |
| 誰能點餐 | 店員用這台電腦或店裡的平板；客人不能連線 | 客人用自己的手機，店員用櫃檯 POS |
| 沒有的功能 | 顧客頁、會員點數、評價、第三方登入 | — |

兩種版本的櫃檯 POS、製作清單、報表與今日帳單相同。之後從簡單版改成資料庫版，資料會自動搬過去。公開部署方式見 [DEPLOYMENT.md](DEPLOYMENT.md)。

## 店家安裝（簡單版）

1. 在 GitHub 按「Code → Download ZIP」，下載後按右鍵選「解壓縮全部」。
2. 點兩下 **安裝.bat**。電腦沒有 Node.js 時會先幫忙安裝（免費，需要網路）。
3. 依畫面輸入 `1`，回答要不要用平板，設定老闆密碼。瀏覽器會自動打開櫃檯 POS。
4. 之後每天點兩下 **啟動.bat**。使用時不要關閉那個視窗，關掉就是停止系統。

- 檔案是從網路下載的，Windows 可能會顯示「Windows 已保護您的電腦」，按「其他資訊 → 仍要執行」。
- 要用平板時：平板連店裡員工用的 Wi-Fi，打開啟動視窗列出的網址。這個 Wi-Fi 的密碼不要給客人，客人用的 Wi-Fi 請另外開一個。Windows 詢問是否允許連線時，只勾選「私人網路」。
- 備份：關閉系統後複製 `shop.db`，菜單、訂單與照片都在這個檔案裡。

## 用指令執行（Windows PowerShell）

```powershell
cd 你放這個資料夾的位置
npm ci           # 只用簡單版可以省略
npm run setup    # 選 1 簡單版或 2 資料庫版，並設定老闆密碼
npm start
```

資料庫版可以先用 `npm run db:check` 檢查連線、`npm run db:migrate` 建立資料表；不執行也會在啟動時自動建立。

| 頁面 | 網址 | 示範帳號 |
|---|---|---|
| 顧客點餐（資料庫版） | http://localhost:3000/ | demo / demo1234（也可自己註冊） |
| 老闆後台 | http://localhost:3000/boss | boss / boss1234 |
| 櫃檯 POS | http://localhost:3000/pos | boss / boss1234（平板全螢幕使用） |
| 今日帳單 | http://localhost:3000/bill | 同老闆後台 |

- 剛架設好只有 6 道單品、1 個套餐。想要和簡報截圖一樣的 20 道單品、4 個套餐，先 `npm start` 啟動一次再停止，執行 `node database/expand-menu.js --apply`；也可以在老闆後台自己新增。
- 簡單版改用資料庫版：重新執行 `npm run setup` 選 2，資料庫若是空的，第一次啟動會把 `shop.db` 的資料搬進去，原檔保留。
- 以前用 JSON 檔的版本：啟動時若還沒有資料，會自動把 `data.json` 和 `uploads/` 搬進來一次，原檔保留。
- 資料庫版：首次啟動在 PostgreSQL 建立獨立的 `breakfast_shop` schema，沒有舊資料才建立示範資料。已初始化就不重複匯入，刪除本機的舊檔不會清空資料庫。
- `.env` 僅供本機使用，不提交 GitHub。組員可從範本建立自己的設定；部署時在主機設定環境變數。請勿將含密碼的網址貼入原始碼、HackMD 或 commit。
- 舊版 PostgreSQL 會自動升級：v2 新增售完日期及訂單備註欄位，v3 新增照片資料表，v4 新增時段容量欄位（預設 0＝不限制）、訂單原選取餐時間欄位，以及櫃檯 POS 的來源、內用外帶、付款方式與收款欄位，v5 新增送單編號，保留舊帳號、點數與訂單。詳見 [DATABASE.md](DATABASE.md)。
- 換埠號：`$env:PORT="3001"; node server.js`
- 設定老闆密碼：`npm run setup`。在第一次啟動、或原本還在用示範密碼時套用；已經改過的密碼不會被換掉。
- 為了方便測試，預設營業時間是 06:00–21:00，可以在後台「設定」改成實際時間。

## 需求對照

| 需求 | 實作方式 | 位置 |
|---|---|---|
| 基本 1　老闆與顧客兩種角色 | 帳號密碼登入（scrypt 雜湊）。老闆和顧客的 API 權限分開 | 登入對話框、/boss |
| 基本 2　老闆上架餐點 | 名稱、單價、分類、說明、照片、客製選項群組（單選必選／單選可不選／複選，選項可加價），可上架或下架 | 後台 → 餐點 |
| 基本 3　顧客瀏覽完整菜單 | 依分類顯示，含照片、評分、本月熱門標籤 | 顧客頁 |
| 基本 4　規定時段內點餐 | 只能在營業時間內下單，老闆也可以暫停接單 | 後台 → 設定 |
| 基本 5　設定預定取餐時間 | 至少下單後 15 分鐘，且不能晚於打烊時間。前端和伺服器都會檢查 | 購物車 |
| 基本 6　老闆即時收單、接受或拒絕 | 新訂單即時推播，並有提示音、閃爍。拒絕時要填原因。距離取餐 10 分鐘內還沒接單會顯示紅色提醒；取餐時間到了仍未接單，系統自動取消並退回點數 | 後台 → 訂單 |
| 基本 7　接受後產生序號、加入製作清單 | 接單時才給號碼（A01、A02…，每日重編）。製作清單依取餐時間排序 | 後台 → 訂單 |
| 基本 8　顧客查看訂單狀態 | 待接單 → 已接單 → 製作完成 → 已取餐，附進度條 | 顧客頁 → 我的訂單 |
| 基本 9　「已接單」「餐點完成」通知 | 頁面提示＋提示音。分頁在背景時跳出瀏覽器通知 | 顧客頁 |
| 進階 1　套餐 | 名稱、價格、餐點組合、照片、說明 | 後台 → 套餐 |
| 進階 2　即時推播 | Server-Sent Events（`/api/events`），不再輪詢 | 全站 |
| 進階 3　評價與評分 | 餐點製作完成或已取餐後，可以對每項餐點打 0–5 星並留言。餐點資訊頁顯示平均、星等分布和評論 | 我的訂單 → 評價 |
| 進階 4　銷售統計 | 今日、本月、全部：營業額、客單價、線上／現場單數、各餐點銷售排行、評價星等分布 | 後台 → 銷售統計 |
| 故事 US-15　歷史訂單與營收報表 | 自訂日期區間（最多 366 天）查詢訂單、每日營業額、匯出 CSV | 後台 → 歷史報表 |
| 故事 US-16　今日售完 | 餐點可標記「今日售完」，隔天自動恢復；含售完餐點的套餐一併停售，下單時伺服器也會擋 | 後台 → 餐點 |
| 故事 US-17　再點一次 | 我的訂單每筆可一鍵把同樣的餐點與選項加回購物車；下架或售完的略過，選項已變更的改用預設並提醒 | 我的訂單 → 再點一次 |
| 故事 US-18　訂單備註 | 購物車可填寫訂單備註（選填，50 字內），確認視窗、我的訂單、老闆訂單卡、歷史報表與 CSV 都會顯示 | 購物車、後台 → 訂單 |
| 故事 US-22　取餐時段容量上限（Iteration 3） | 老闆設定每 15 分鐘最多幾份（0 = 不限制）；顧客選取餐時間時看得到各時段剩餘份數，額滿時自動順延到最近有名額的時間（確認視窗告知、同意才送出，訂單保留原選時間）；伺服器下單時在交易鎖內再檢查，同時下單也不會超賣；拒絕、取消會釋放名額 | 後台 → 設定、購物車 |
| 故事 US-23　櫃檯 POS 點餐（Iteration 3） | 沒有實體 POS 機，用網頁模擬平板收銀：大按鈕點餐、客製選項、內用／外帶、現金數字鍵盤自動找零或行動支付（模擬），收款後直接進製作清單並取號、顯示可列印收據；現場單算進時段份數與統計（另列線上／現場），不發點數 | /pos |
| 故事 US-24　選擇儲存方式（Iteration 3） | 「安裝.bat」或 `npm run setup` 選簡單版（SQLite，只在店內使用）或資料庫版（PostgreSQL）；訂單規則與畫面共用一套程式 | 架設時 |
| 故事 US-25　列印今日帳單（Iteration 3） | 用出單機的 80mm 熱感紙列印：帳單日期、列印時間（到秒）、營業額、現金／行動支付／線上金額、餐點份數與每筆訂單；長度依內容決定 | 後台 → 訂單、POS → 今日現場單、/bill |
| 故事 US-26　重複送單防護（Iteration 3） | 送出時斷線可以直接再按一次，只會有一張訂單，點數與份數也只算一次；櫃檯 POS 相同 | 顧客頁 → 送出訂單、POS → 確認收款 |
| 進階 5　第三方登入 | GitHub、Google OAuth 2.0（需要設定，見下方） | 登入對話框 |
| 故事：會員點數（陳科宇） | 每 30 元 1 點（後台可改），取餐後入帳。點數可折抵，1 點 = 1 元。取消訂單會退回用掉的點數，並扣回這筆訂單得到的點數 | 購物車、我的訂單 |

**和使用者故事不同的地方**：江宗衡的故事寫「送出訂單後產生取餐號碼」，題目基本需求 #7 則寫「訂單被接受時產生序號」。本系統依照題目需求 #7：送出後先顯示「訂購成功、等待店家接單」，接單後才產生 A01，並通知顧客。這一點建議在 Miro 上同步修改。

## 客製選項

每道餐點可以有最多 6 組選項群組，每組選一種選擇方式：

| 方式 | 例子 | 顧客端 |
|---|---|---|
| 單選（必選） | 冰塊：正常冰、少冰、去冰、熱 | 預設選第一個，一定要選一個 |
| 單選（可不選） | 吐司：去邊、加厚片+5 | 可以不選，最多一個 |
| 複選 | 加料：加蛋+10、加起司+10 | 可以選好幾個 |

- 老闆在後台輸入時用逗號分隔，要加價就寫「+金額」，例如 `加蛋+10, 加起司+10`。
- 套餐會顯示每一項餐點自己的選項（例如早八套餐的奶茶可以選冰塊、甜度），加料的錢會加到套餐價格上。
- 單價（含加價）由伺服器重新計算，前端傳來的金額不採用。
- 舊版 `data.json` 裡的「客製選項」會在啟動時自動轉成一組「選項」群組，不用刪資料。

## 用手機測試（資料庫版）

**在電腦上模擬**：Chrome 按 `F12` → `Ctrl+Shift+M`，上方選 iPhone 或 Android 機型。顧客和老闆要同時登入時，其中一個用無痕視窗。

**用真的手機（同一個 Wi-Fi）**

1. 電腦執行 `npm start`
2. 在 PowerShell 輸入 `ipconfig`，找「IPv4 位址」，例如 `192.168.1.23`
3. 手機瀏覽器打開 `http://192.168.1.23:3000`（老闆後台是 `/boss`，櫃檯 POS 是 `/pos`，POS 用平板橫放最順手）
4. 打不開：Windows 防火牆要允許 Node.js 使用「私人網路」；學校 Wi-Fi 常封鎖裝置互連，改用手機熱點

用 `http://` 連線時，手機不會跳出瀏覽器通知（瀏覽器規定要 HTTPS）。頁面內的提示和提示音照常運作。

**產生公開網址（不同網路、展示用）**

```powershell
winget install Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:3000
```

會得到一個 `https://xxxx.trycloudflare.com` 網址，任何手機都能開，而且有 HTTPS。這種臨時網址每次都不同，也不支援即時通知（SSE），只適合短暫展示；簡單版不要用這個方式對外開放。要測第三方登入時，啟動前設定 `$env:BASE_URL="https://xxxx.trycloudflare.com"`，並把 OAuth 的 Callback URL 改成這個網址。

## 第三方登入設定（選用）

沒有設定時按鈕是灰的，其他功能照常使用。

1. GitHub：Settings → Developer settings → OAuth Apps → New，Callback URL 填 `http://localhost:3000/auth/github/callback`
2. Google：Google Cloud Console → 憑證 → OAuth 用戶端 ID（網頁應用程式），重新導向 URI 填 `http://localhost:3000/auth/google/callback`
3. 啟動前設定環境變數：

```powershell
$env:GITHUB_CLIENT_ID="..."; $env:GITHUB_CLIENT_SECRET="..."
$env:GOOGLE_CLIENT_ID="..."; $env:GOOGLE_CLIENT_SECRET="..."
node server.js
```

本版需要 Node.js 24 以上。如果不是在 localhost，請另外設定 `$env:BASE_URL="https://你的網址"`。

## 安全措施

- 密碼用 scrypt 加鹽雜湊。登入用 HttpOnly、SameSite=Lax 的 cookie，有效 7 天。
- 寫入類請求只接受 JSON，加上 SameSite cookie 防止跨站偽造請求。
- 伺服器會重新檢查價格、選項、數量（1–20）、取餐時間和點數，不信任前端傳來的金額。
- 照片只接受 PNG、JPG、WEBP、GIF，上限 2 MB，檔名隨機產生，前端會先縮圖。
- 輸出到畫面的文字都會做 HTML 跳脫。
- 簡單版預設只有這台電腦打得開；選了平板才開放給店內網路，而且一定要先設定老闆密碼。來源不是店內網路的位址一律拒絕。
- 次數限制：每個來源每分鐘 600 次請求、10 分鐘註冊 30 個帳號；每位顧客最多 5 張待接單訂單；每個帳號最多 20 個即時通知連線。這些可以擋下單一來源的大量請求，擋不住很多台電腦同時發動的攻擊。
- 店內網路使用 `http://`，內容沒有加密，所以員工用的 Wi-Fi 不要和客人共用。
- 同一個來源 IP 對同一個帳號在 10 分鐘內登入失敗 5 次，會暫時鎖住 10 分鐘，防止有人一直猜密碼。
- PostgreSQL 交易會同時提交訂單與點數，失敗時回滾；即時通知在提交成功後才發送。雲端連線驗證 TLS 憑證。

## API

| 方法 | 路徑 | 權限 | 說明 |
|---|---|---|---|
| POST | /api/register, /api/login, /api/logout | — | 帳號 |
| GET | /api/me | — | 目前登入者 |
| GET | /api/auth/providers | — | 第三方登入是否已設定 |
| GET | /auth/:provider, /auth/:provider/callback | — | GitHub／Google 登入與回呼 |
| GET | /healthz | — | 服務健康檢查 |
| GET | /api/menu | — | 菜單、套餐、營業狀態（含今日各時段已訂份數）、評分摘要、本月熱門 |
| GET | /api/ratings/:ref | — | 某餐點的評論（ref 例如 `item:4`） |
| POST | /api/orders | 顧客 | 下單 `{items:[{type:'item',ref,qty,choices:{冰塊:['少冰']}} 或 {type:'combo',ref,qty,parts:[{...},{...}]}], pickupTime, usePoints, remark, requestedTime, requestKey}`；`requestedTime` 只在額滿順延時附上。時段額滿回 409。`requestKey`（選填）是送單編號，同一張再送回 200 與原訂單 |
| GET | /api/my/orders | 顧客 | 我的訂單 |
| POST | /api/orders/:id/cancel | 顧客 | 取消（限待接單） |
| POST | /api/orders/:id/rate | 顧客 | 評價 `{ratings:[{ref,stars,comment}]}` |
| GET | /api/events | 登入者 | 即時推播（SSE） |
| GET | /api/boss/orders | 老闆 | 今日與未結束訂單 |
| POST | /api/boss/orders/:id/accept, /reject, /status, /cancel | 老闆 | 接單、拒絕、製作完成或已取餐、取消 |
| GET/POST/PUT/DELETE | /api/boss/menu, /api/boss/combos | 老闆 | 餐點與套餐管理 |
| POST | /api/boss/upload | 老闆 | 上傳照片 |
| GET/PUT | /api/boss/settings | 老闆 | 營業時間、接單開關、點數門檻、時段容量上限（slotCapacity） |
| GET | /api/boss/stats?range=today\|month\|all | 老闆 | 銷售統計 |
| GET | /api/boss/history?from=YYYY-MM-DD&to=YYYY-MM-DD | 老闆 | 歷史訂單與營收報表（區間最多 366 天，明細最多 500 筆） |
| GET | /api/boss/daily-bill | 老闆 | 今日帳單（當日摘要、餐點份數、訂單明細、讀取時間） |
| POST | /api/boss/menu/:id/soldout | 老闆 | 標記或取消今日售完 `{soldOut: true/false}` |
| POST | /api/pos/orders | 老闆 | 櫃檯現場點餐 `{items, remark, dining:'內用'\|'外帶', payMethod:'現金'\|'行動支付', cashReceived, requestKey}`，直接已接單並取號 |

## 驗證與部署範圍

- CI/CD：以 `main` 為目標的 PR 和推送到 `main` 的版本，會由 GitHub Actions 使用臨時 PostgreSQL 自動測試。Render 的一次性設定見 [CI/CD 操作說明](docs/CI-CD.md)。

- `npm test`：資料庫版使用隔離的 PostgreSQL 測試 schema，簡單版使用暫存資料夾，測完自動清除。只測簡單版可執行 `node --test test/simple.test.js test/network.test.js`，不需要 PostgreSQL。
- `npm run test:pooled`：使用 Neon 對應的池化網址重跑相同測試，不改寫 `.env`。
- 照片已改存 PostgreSQL，不需要付費磁碟；`render.yaml` 提供免費 Web Service 設定。SSE 通知先以一個 Node.js 服務提供，免費方案休眠期間不會持續處理訂單。
- 目前每次請求讀取完整資料、只寫回有變動的資料列，適合小型店家的資料量；大量訂單的分頁查詢與多台伺服器之間的通知尚未實作。
