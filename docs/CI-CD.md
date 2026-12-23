# CI/CD 設定與操作

## 更新流程

組員將功能分支推上 GitHub → 開啟以 main 為目標的 PR → Actions 自動測試 → 組長審查並合併 → main 測試通過 → Render 部署。

CI 設定在 `.github/workflows/ci.yml`。開啟或更新以 `main` 為目標的 PR 時會測試，合併或推送到 `main` 後會測試該版本。也可從 Actions 手動執行。使用 Node.js 24.12.0，先執行 `npm ci`，再執行 `npm run check` 檢查所有 JavaScript 的語法（包含網頁裡的程式），最後執行 `npm test`。本機修改後也執行這兩個指令。

每次測試都建立臨時 PostgreSQL 18 服務，使用專用測試帳密。測試涵蓋登入權限、菜單與設定、訂單流程、點數交易、取餐時段容量、櫃檯 POS、今日帳單、照片保存和重啟後資料保存，以及使用 SQLite、只在店內使用的簡單版與次數限制。測試不需要 Neon 的 DATABASE_URL，也不需要 Google／GitHub 登入密鑰，不會操作正式資料庫。第三方登入使用假的登入服務測試；真的 Google／GitHub 授權不在這組測試範圍。

## 現有 Render 服務的一次性設定

修改 `render.yaml` 不會自動更新以 Dashboard 手動建立的服務，必須確認 Dashboard：

1. 開啟原本的 `beining-breakfast` 服務 → Settings。
2. Branch 設為 `main`。
3. Auto-Deploy 設為 **After CI Checks Pass**，儲存。
4. Build Command：`npm ci`；Start Command：`npm start`；Health Check Path：`/healthz`。
5. 保留原本 Render 的 DATABASE_URL、BOSS_PASSWORD、BASE_URL 與第三方登入設定，不要貼到 GitHub。

本設定沿用現有免費 Web Service 和 Neon，不建立付費資源，也不需要 Deploy Hook 或新增部署密鑰。未來使用 Blueprint 建立服務時，`render.yaml` 已指定 main 與 `checksPass`。

Render 在 main 沒有檢查或有失敗檢查時不自動部署；全數通過後才部署。手動部署可繞過這項自動部署條件，平常請使用 PR 流程。

## 驗證與失敗排查

1. GitHub → Actions → CI，確認 `PostgreSQL integration tests` 顯示綠色；PR 的測試通過不等於已上線。
2. 合併 main 後，確認 main 對應的 CI 也通過。
3. Render → Events／Deploys，核對部署的 commit SHA 與 main 一致，等待 Live。
4. 開啟 `/healthz`，確認 `status` 為 `ok`，再用網站實際登入、瀏覽菜單。
5. 測試失敗：查看 Actions 紅色步驟，修正後 push；部署失敗：查看 Render Logs，確認環境變數與資料庫連線。請勿公開完整連線字串或密鑰。

建議儲存庫管理者將 `main` 設定為必須經 PR，並要求 `PostgreSQL integration tests` 通過後才能合併。這需要管理者權限，與 Render 的部署檢查是兩個設定。

## 報告說明

「開啟或更新 PR 時，GitHub Actions 會用獨立測試資料庫檢查。合併 main 後，該版本測試通過才由 Render 自動更新網站。」

只有在 GitHub 實際綠燈且 Render 已核對同一版部署後，才能說整條 CI/CD 已驗證。

參考：[GitHub PostgreSQL services](https://docs.github.com/en/actions/tutorials/use-containerized-services/create-postgresql-service-containers)、[Render 自動部署](https://render.com/docs/deploys#integrating-with-ci)。
