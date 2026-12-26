# Technical Decisions

> 狀態：初步技術決策（Implementation baseline）  
> 日期：2026-12-26  
> 本文件記錄本作業採用的技術、選擇理由、限制及驗證方式。若實作結果與預期不同，應更新本文件及相關規格。

## 1. 決策摘要

| 項目 | 決定 | 選擇理由 |
|---|---|---|
| 開發環境 | Windows 10 1803 | 沿用現有環境，避免為作業升級作業系統 |
| Runtime | Node.js v26 | 目前已安裝，可直接使用 |
| Backend | Node.js + Express 5 | 建置成本低，適合 REST API 與 SSE |
| Frontend | Vue 3 + Vuetify 3 | 符合作業要求，且開發者熟悉 |
| Build tool | Vite | Vue 官方常見建置工具，啟動及建置流程簡單 |
| Database | PostgreSQL（Neon 託管） | 不需在 Windows 本機安裝資料庫服務，亦可直接供 DEMO 使用 |
| Database client | `pg` | Node.js PostgreSQL driver，直接使用 SQL，減少 ORM 初期設定 |
| API | REST | 一般資料讀寫使用 HTTP API |
| Realtime | Server-Sent Events（SSE） | 需求以伺服器單向推送場次異動為主 |
| Deployment | Render（候選） | 預計以單一 Node.js Web Service 提供 API、SSE 與前端靜態檔案 |

以上為作業的實作基線，不代表所有服務的免費方案、可用性或效能已完成驗證。

## 2. 開發環境

- 作業系統：Windows 10。
- Node.js：v26（沿用目前已安裝版本）。
- 套件管理：npm。
- Git：沿用現有 Git for Windows / Git Bash 工作流程。
- 要求不安裝過多程式。

前端與後端均使用 Node.js 工具鏈，降低環境切換成本。

## 3. Backend：Node.js + Express 5

採用 Express 提供 REST API 與 SSE endpoint。

選擇理由：
- 不需要額外架設 PHP 執行環境。
- Node.js 的非同步 I/O 適合維持 SSE 長連線；閒置連線不需要各自占用一個執行緒。
- Express 路由與 middleware 機制簡單，足以支援本作業的 API、登入驗證及權限檢查。

注意事項：
- Node.js 並非沒有連線上限，仍需考慮記憶體、檔案描述符、反向代理 timeout、部署平台限制及廣播效率。
- CPU 密集工作不應直接阻塞 event loop。
- SSE 連線需處理 client disconnect、heartbeat、重連及事件補送。
- 不在 Node.js 記憶體中保存唯一的異動紀錄；資料庫才是持久化來源。

## 4. Database：Neon PostgreSQL

採用 Neon 託管 PostgreSQL，開發與 DEMO 使用同一個 PostgreSQL 資料庫。

選擇理由：
- Windows 本機不必安裝或維護資料庫服務。
- 可直接提供雲端 DEMO 使用。
- PostgreSQL 支援交易、唯一限制及條件更新，可用來保護報到流程的一致性。
- 不必在 SQLite 與正式部署資料庫之間切換。

Node.js 使用 `pg` 套件連線。資料庫連線字串透過環境變數提供，不寫入 Git。

限制與注意事項：
- Neon 免費方案可能有閒置暫停、連線數及資源額度限制；開始實作前應確認當下方案規則。
- 使用連線池，並依部署平台限制設定合理的 pool size。
- 部署環境使用平台提供的環境變數設定資料庫連線字串。
- Schema 及測試資料應以 migration／SQL 檔案管理，避免只靠手動修改雲端資料庫。
- 測試併發報到時，應使用 PostgreSQL 實際驗證交易與唯一性約束。

## 5. Frontend：Vue 3 + Vuetify 3 + Vite

- Vue 3 作為前端框架。
- Vuetify 3 作為 UI component framework。
- Vite 負責開發伺服器及 production build。
- Vue Router 管理參加者與工作人員頁面。
- 一般 API 使用 `fetch` 或 Axios；初期可使用原生 `fetch`，減少依賴。
- SSE 使用瀏覽器原生 `EventSource`。

前端以手機優先設計，參加者議程需能在單手操作情境下快速瀏覽。

## 6. API 與部署架構

採用單一 Repository，前後端分開開發：

```text
project/
├── frontend/       # Vue 3 + Vuetify 3
├── backend/        # Express API + SSE
├── database/       # SQL schema / migrations / seed
├── docs/
└── README.md
```

開發階段：
- Vite 開發伺服器提供前端。
- Express 提供 API 與 SSE。
- Vite proxy 將 `/api` 請求轉送至 Express，避免開發時額外處理 CORS。

部署階段（預計）：
- 執行 Vue production build。
- Express 提供 `frontend/dist` 靜態檔案及 `/api` API、SSE endpoint。
- Express 與 PostgreSQL 透過環境變數連線。
- Render 為候選平台；部署前需確認免費服務休眠、長連線、啟動時間及環境變數限制。

## 7. 即時更新：SSE

選擇 SSE 而非 WebSocket，因為本作業主要需求是伺服器將場次異動推送給參加者；參加者不需要透過同一條即時連線持續向伺服器傳送資料。

### 事件流程

1. 參加者先呼叫 REST API 取得最新議程快照及事件游標。
2. 前端使用 `EventSource` 建立 SSE 連線。
3. 工作人員發布異動時，後端先在資料庫交易中更新場次並新增異動事件。
4. 交易成功後，Node.js 將事件推送給目前連線的參加者。
5. SSE event 帶有可排序且持久化的事件 ID。
6. 瀏覽器自動重連時，伺服器依 `Last-Event-ID` 補送之後的事件。
7. 若游標無效、事件已不在可補送範圍，前端重新取得完整議程快照。

### 必須注意

- 事件必須先成功寫入資料庫，再進行推送，避免推送成功但資料未持久化。
- 伺服器重啟後仍須能依資料庫補送事件。
- SSE handler 必須在 client disconnect 時清除該連線的資源。
- 可定期傳送 comment heartbeat，降低代理伺服器或網路設備因閒置而中斷連線的機率。
- 需確認部署平台與反向代理支援長時間 HTTP response，並關閉不適當的 response buffering。
- 多個 Node.js instance 時，單一 instance 的記憶體廣播無法通知其他 instance；本作業先以單一 instance 為目標，未來可加入 PostgreSQL LISTEN/NOTIFY 或訊息中介層。

## 8. 報到一致性

報到成功與否由 PostgreSQL 決定，不由前端按鈕狀態決定。

基本原則：
- `ticket_code` 設定唯一限制。
- 報到狀態以資料庫欄位保存。
- 使用條件式 UPDATE 或交易確保只有第一個請求能將未報到狀態改為已報到。
- 同時送出兩個報到請求時，只允許其中一個更新成功；另一個回傳「已報到」。
- 報到狀態更新及必要稽核事件應在同一交易內完成。

## 9. 環境變數與機密

至少會使用：

```dotenv
PORT=3000
DATABASE_URL=postgresql://...
SESSION_SECRET=replace-with-a-long-random-secret
```

- 實際 `.env` 不可提交 Git。
- Repository 應提供 `.env.example`，只放變數名稱及假資料。
- Neon connection string、session secret、正式帳密不得寫入程式碼、README 或 AI 對話。
- 部署平台需設定相同名稱的環境變數。

## 10. 驗證計畫

| 決策／需求 | 驗證方式 |
|---|---|
| Windows 環境可建置 | 本機成功安裝依賴、啟動前後端及完成 production build |
| Express API 可用 | API smoke test |
| PostgreSQL 連線 | 本機與部署環境皆可連線、執行 migration |
| 報到不重複 | 自動化測試同一票券的重複及併發請求 |
| SSE 即時更新 | 開啟兩個瀏覽器，發布異動後兩邊皆收到 |
| SSE 斷線補送 | 中斷連線期間發布多筆事件，重連後確認完整收到 |
| 伺服器重啟 | 重啟後仍能讀取資料庫事件並補送 |
| 弱網路 | Chrome DevTools Slow 4G 與離線情境測試 |
| DEMO 部署 | 確認服務喚醒、資料庫連線、SSE 長連線及環境變數 |

## 11. 尚未採用的技術

| 技術 | 暫不採用原因 |
|---|---|
| PHP | 目前 Windows 環境尚未架設 PHP，增加準備時間 |
| SQLite | 雖然本機簡單，但 DEMO 主機檔案持久性及部署環境需額外處理；為避免切換資料庫，直接採 PostgreSQL |
| MySQL | 使用者目前沒有可立即使用的 MySQL Server；本作業改用託管 PostgreSQL 降低環境建置成本 |
| WebSocket | 需求以伺服器單向推送為主，SSE 較簡單 |
| Redis | 初版單一 Node.js instance 不需要額外訊息服務 |
| Docker | 目前目標是快速完成可執行 DEMO，先不增加容器環境設定 |
| ORM | 初期使用 `pg` 與明確 SQL，降低額外抽象及設定成本；若後續複雜度增加再評估 |

## 12. 決策變更紀錄

| 日期 | 決策 | 理由 |
|---|---|---|
| 2026-12-26 | 選擇 Node.js + Express | 現有環境已有 Node.js，避免重新架設 PHP |
| 2026-12-26 | 選擇 Neon PostgreSQL | 不需本機安裝資料庫，開發與 DEMO 可使用同一資料庫 |
| 2026-12-26 | 選擇 Vue 3 + Vuetify 3 + Vite | 符合作業要求並沿用熟悉技術 |
| 2026-12-26 | 選擇 SSE | 場次異動以伺服器單向推送為主 |
| 2026-12-26 | 初版採單一 Node.js service | 降低部署與跨服務通訊複雜度 |
