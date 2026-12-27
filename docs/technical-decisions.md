# Technical Decisions

> 狀態：實作基線（Implementation baseline）  
> 更新日期：2026-12-27  
> 本文件記錄已選定的技術、選擇理由、限制及驗證狀態。尚未完成驗證的項目不代表已達成。

## 1. 決策摘要

| 項目 | 決定 | 狀態／理由 |
|---|---|---|
| 開發環境 | Windows 10 1803 | 沿用現有環境，避免為作業升級作業系統 |
| Runtime | Node.js v26 | 已安裝並使用 |
| Package manager | npm | 已使用 |
| Backend | Node.js + Express 5 | 已初始化，health endpoint 可用 |
| Frontend | Vue 3 + Vuetify 3 | 已初始化，Vite proxy 可連接 Backend |
| Build tool | Vite | 已使用 |
| Database | Neon 託管 PostgreSQL | 已建立並成功連線 |
| Database driver | `pg` | 已安裝並成功測試連線 |
| Schema migration | 原生 SQL + Node.js runner | 已完成 001–004，並驗證重複執行 |
| API | REST | 參加者及報到 API 部分完成 |
| Realtime | Server-Sent Events（SSE） | 已選定，尚未實作 |
| Deployment | Render（候選） | 尚未定案及驗證 |

## 2. 開發環境

- 作業系統：Windows 10 Pro 1803。
- Runtime：Node.js v26。
- 套件管理：npm。
- 版本控制：Git for Windows，主要使用 Git Bash。
- 不要求安裝 PHP、Apache、MySQL Server、Docker、WSL 或 Redis。

前後端均使用 Node.js 工具鏈，降低環境切換及建置成本。

## 3. Backend：Node.js + Express 5

採用 Express 提供 REST API 與 SSE endpoint。

選擇理由：

- 目前環境已有 Node.js，不需額外架設 PHP 執行環境。
- Node.js 非同步 I/O 適合處理 HTTP API 與 SSE 長連線。
- Express middleware 與 routing 足以支援本作業的 API、登入驗證及權限檢查。

實作原則：

- `server.js` 負責建立 Express app 及啟動 HTTP server。
- 資料庫連線集中於 `db.js`，使用 `pg.Pool`。
- 載入環境變數必須先於載入資料庫模組；目前 `db.js` 本身不載入 dotenv。
- 開發模式使用 Node.js `--watch`，不額外安裝 nodemon。
- 不在 Node.js 記憶體中保存唯一的場次異動紀錄；PostgreSQL 才是持久化來源。

注意事項：Node.js 仍受記憶體、檔案描述符、反向代理 timeout、部署平台限制及廣播效率影響。CPU 密集工作不應直接阻塞 event loop。

## 4. Database：Neon PostgreSQL

採用 Neon 託管 PostgreSQL，開發與 DEMO 預計使用同一個資料庫。

選擇理由：

- Windows 本機不必安裝或維護資料庫服務。
- 同一套 PostgreSQL schema 可供開發及 DEMO 使用，避免切換資料庫。
- PostgreSQL 支援交易、唯一限制及條件式寫入，可保護報到流程的一致性。

連線方式：

- 使用 `pg` 套件及 `pg.Pool`。
- 連線字串由 `DATABASE_URL` 環境變數提供。
- 目前 Pool 設定 `max: 5`、`idleTimeoutMillis: 30000`、`connectionTimeoutMillis: 10000`。
- Neon connection string 使用 SSL，實際設定由 Neon 提供的連線字串決定。

Migration：

- 不使用 ORM。
- Schema 變更以 `backend/database/migrations/*.sql` 管理。
- `backend/src/migrate.js` 依檔名排序執行 migration。
- `schema_migrations` 記錄已套用的 migration filename。
- 每份 migration 使用 transaction；失敗時 rollback。
- Migration 應可重複執行；已記錄的版本會略過。

目前狀態：

- 已建立 `companies`、`staff_users`、`attendees`、`attendee_changes`、`check_ins`。
- 已建立 `rooms`、`speakers`、`sessions`、`session_speakers`、`session_events`。
- 已完成 migration 001–004，並驗證第一次執行成功、第二次執行略過已套用版本。
- 已於 Neon PostgreSQL 驗證資料表、索引、主鍵、外鍵及 CHECK constraints。

注意事項：

- Neon 方案可能有閒置暫停、連線數及資源額度限制，部署前需確認當時方案規則。
- Pool size 應配合部署 instance 數量及資料庫連線限制。
- 測試併發報到必須使用 PostgreSQL 實際驗證交易與唯一限制。
- `.env` 不得提交 Git；`.env.example` 僅放變數名稱及假資料。

## 5. Frontend：Vue 3 + Vuetify 3 + Vite

- Vue 3 作為前端框架。
- Vuetify 3 作為 UI component framework。
- Vite 負責開發伺服器及 production build。
- Vue Router 管理參加者與工作人員頁面。
- 一般 API 初期使用原生 `fetch`，避免增加不必要依賴。
- SSE 使用瀏覽器原生 `EventSource`。

前端以手機優先設計。參加者議程需能在單手操作情境下快速瀏覽；工作人員報到介面需降低搜尋、確認及報到所需步驟。

## 6. Repository 與部署架構

採用單一 Repository，前後端分開開發：

```text
conference-checkin/
├── backend/
│   ├── database/migrations/
│   └── src/
├── frontend/
│   └── src/
├── docs/
├── assumptions.md
└── README.md
```

開發階段：

- Vite 開發伺服器提供前端。
- Express 提供 API 與未來的 SSE endpoint。
- Vite proxy 將 `/api` 請求轉送至 `http://localhost:3000`，避免開發時額外處理 CORS。

部署方向（尚未定案）：

- 執行 Vue production build。
- 評估由 Express 提供 `frontend/dist` 靜態檔案及 `/api` API、SSE endpoint。
- Express 與 PostgreSQL 透過環境變數連線。
- Render 為候選平台；部署前需確認免費服務休眠、SSE 長連線、啟動時間、暫存檔案及環境變數限制。

## 7. 即時更新：SSE

選擇 SSE 而非 WebSocket，因為本作業主要需求是伺服器將場次異動推送給參加者；參加者不需要透過同一條即時連線持續向伺服器傳送資料。工作人員發布異動使用一般 HTTP API。

### 7.1 事件流程

1. 參加者呼叫 REST API 取得完整議程快照及最新事件 ID。
2. 前端使用 `EventSource` 建立 SSE 連線，初次連線帶入取得的事件游標。
3. 工作人員發布異動時，後端在同一個 PostgreSQL transaction 中更新場次及新增 `session_events`。
4. Transaction commit 成功後，Node.js 才將事件推送給目前連線的參加者。
5. 每個 SSE event 使用持久化且可排序的事件 ID。
6. 瀏覽器自動重連時，伺服器依 `Last-Event-ID` 補送後續事件。
7. 若游標無效、已超出保留範圍或無法確認事件連續性，前端重新取得完整議程快照。

### 7.2 必須注意

- 事件必須先成功寫入資料庫，再進行推送，避免推送成功但資料未持久化。
- 伺服器重啟後仍須能依資料庫補送事件。
- SSE handler 必須在 client disconnect 時清除連線資源。
- 可定期傳送 comment heartbeat，降低代理伺服器或網路設備因閒置而中斷連線的機率。
- 需確認部署平台與反向代理支援長時間 HTTP response，並關閉不適當的 response buffering。
- 初版單一 Node.js instance 可使用程序內連線集合進行即時廣播；資料庫事件仍是唯一持久化來源。
- 未來若改成多 instance，程序內廣播無法通知其他 instance，需評估 PostgreSQL LISTEN/NOTIFY 或訊息中介層。

## 8. 報到一致性

報到成功與否由 PostgreSQL 決定，不由前端按鈕狀態決定。

資料模型：

- `attendees` 代表一個報名名額及其票券資料。
- `check_ins.attendee_id` 設定 UNIQUE，保證同一名額最多一筆報到紀錄。
- 報到時間及操作者保存在 `check_ins`。

建議以原子 INSERT 處理：

```sql
INSERT INTO check_ins (attendee_id, checked_in_by)
SELECT id, $2
FROM attendees
WHERE ticket_code = $1
ON CONFLICT (attendee_id) DO NOTHING
RETURNING id, attendee_id, checked_in_at, checked_in_by;
```

- 回傳一筆資料：本次報到成功。
- 沒有回傳資料時，再查詢票券是否存在及是否已報到，以區分「查無票券」與「已報到」。
- 不同票券可以同時報到，不應使用會造成不必要全表阻塞的鎖定方式。
- 若報到流程需寫入其他稽核資料，應在同一 transaction 完成。

## 9. 環境變數與機密

目前使用的主要環境變數：

```dotenv
PORT=3000
DATABASE_URL=postgresql://...
```

若後續採用 session-based authentication，需再加入隨機且足夠長度的 session secret。

- 實際 `.env` 不可提交 Git。
- Repository 提供 `.env.example`，只放變數名稱及假資料。
- Neon connection string、session secret、正式帳密不得寫入程式碼、README 或公開 AI 對話。
- 部署平台需設定相同名稱的環境變數。

## 10. 驗證狀態與計畫

| 項目 | 驗證方式 | 目前狀態 |
|---|---|---|
| Windows 環境可建置 | 安裝依賴、啟動前後端及 production build | 前後端已初始化；完整 build 驗證待補 |
| Express API | 呼叫 `/api/health` | 已驗證 |
| PostgreSQL 連線 | `npm run db:test` | 已驗證成功 |
| Migration | `npm run db:migrate` 執行兩次 | 已驗證 001–004 第一次成功、第二次略過 |
| 參加者查詢 | 呼叫參加者搜尋及票券查詢 API | 已實作，已驗證 |
| 更換實際出席者 | 呼叫姓名修改 API，檢查目前資料及異動紀錄 | 已實作，已驗證 |
| 異動歷程查詢 | 測試有紀錄、無紀錄及不存在的票券 | 已實作，三種情境均已驗證 |
| 報到不重複 | 同一票券重複及併發請求 | 已實作；首次及重複報到已驗證，併發請求測試待補 |
| 議程資料表 | 檢查 rooms、speakers、sessions、session_speakers | Migration 已完成，資料表、索引及約束已驗證 |
| SSE 事件持久化 | 檢查 session_events 欄位、索引及約束 | Migration 已完成，資料表結構已驗證 |
| SSE 即時更新 | 多個瀏覽器接收異動 | 尚未實作／測試 |
| SSE 斷線補送 | 斷線期間產生事件後重連 | 尚未實作／測試 |
| 伺服器重啟補送 | 重啟後依資料庫事件補送 | 尚未實作／測試 |
| 弱網路 | Chrome DevTools Slow 4G 與離線情境 | 尚未測試 |
| DEMO 部署 | 驗證服務啟動、DB 連線、SSE 及環境變數 | 尚未部署／測試 |

## 11. 暫不採用的技術

| 技術 | 暫不採用原因 |
|---|---|
| PHP | 目前 Windows 環境尚未架設 PHP，增加準備時間 |
| SQLite | 為避免本機與 DEMO 使用不同資料庫，以及部署檔案持久性問題，直接採 PostgreSQL |
| MySQL | 本機沒有可立即使用的 MySQL Server；改用託管 PostgreSQL 降低環境建置成本 |
| WebSocket | 需求以伺服器單向推送為主，SSE 較簡單 |
| Redis | 初版單一 Node.js instance 不需要額外訊息服務 |
| Docker | 目前目標是快速完成可執行 DEMO，先不增加容器環境設定 |
| ORM | 初期使用 `pg` 與明確 SQL，降低額外抽象及設定成本 |

## 12. 決策變更紀錄

| 日期 | 決策 | 理由 |
|---|---|---|
| 2026-12-26 | 選擇 Node.js + Express 5 | 現有環境已有 Node.js，避免重新架設 PHP |
| 2026-12-26 | 選擇 Neon PostgreSQL | 不需本機安裝資料庫，開發與 DEMO 可使用同一資料庫 |
| 2026-12-26 | 選擇 Vue 3 + Vuetify 3 + Vite | 符合作業要求並沿用熟悉技術 |
| 2026-12-26 | 選擇 SSE | 場次異動以伺服器單向推送為主 |
| 2026-12-26 | 初版採單一 Node.js instance | 降低部署與跨服務通訊複雜度 |
| 2026-12-26 | 採用 `pg` 及原生 SQL migration | 避免 ORM 設定成本，讓 schema 變更可追蹤 |
| 2026-12-26 | 第一份 migration 建立 `companies`、`staff_users` | 先建立公司與工作人員基礎資料表 |
| 2026-12-27 | 報到資料拆為 `attendees` 與 `check_ins` | 一筆 attendee 代表名額，報到紀錄以 UNIQUE 約束保證唯一性 |
