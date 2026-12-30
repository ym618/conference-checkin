# Technical Decisions

> 狀態：實作基線（Implementation baseline）  
> 更新日期：2026-12-30
> 本文件記錄已選定的技術、選擇理由、限制及驗證狀態。尚未完成驗證的項目不代表已達成。

## 1. 決策摘要

| 項目 | 決定 | 狀態／理由 |
|---|---|---|
| 開發環境 | Windows 10 1803 | 沿用現有環境，避免為作業升級作業系統 |
| Runtime | Node.js v26 | 已安裝並使用 |
| Package manager | npm | 已使用 |
| Backend | Node.js + Express 5 | 已初始化，REST API 與 SSE endpoint 已實作 |
| Frontend | Vue 3 + Vuetify 3 | 已初始化，Vite proxy 可連接 Backend |
| Build tool | Vite | 已使用 |
| Database | Neon 託管 PostgreSQL | 已建立並成功連線 |
| Database driver | `pg` | 已安裝並成功測試連線 |
| Schema migration | 原生 SQL + Node.js runner | 已完成 001–006；已驗證 migration runner 可略過已套用版本 |
| API | REST | 參加者、報到、議程查詢及場次異動 API 已實作 |
| Realtime | Server-Sent Events（SSE） | 已實作事件持久化、即時推送及斷線補送，已完成手動測試 |
| Authentication | express-session + PostgreSQL session store | 已實作登入、登出、目前使用者查詢及 API 角色檢查 |
| Deployment | Render Web Service（Free plan） | 已部署並連接既有 Neon PostgreSQL；health check 及公開議程已由使用者確認 |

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
- API route 依業務功能分開管理，包含參加者、報到及場次相關 API。
- 場次資料更新與事件紀錄寫入必須在同一個 PostgreSQL transaction 中完成。

目前已實作的 API：

| Method | Endpoint | 功能 |
|---|---|---|
| POST | `/api/auth/login` | 工作人員登入 |
| POST | `/api/auth/logout` | 工作人員登出 |
| GET | `/api/auth/me` | 取得目前登入者 |
| GET | `/api/health` | 健康檢查 |
| GET | `/api/attendees` | 搜尋參加者 |
| GET | `/api/attendees/:ticketCode` | 查詢票券及報到狀態 |
| PATCH | `/api/attendees/:ticketCode/name` | 更換實際出席者姓名 |
| GET | `/api/attendees/:ticketCode/changes` | 查詢姓名異動歷程 |
| POST | `/api/check-ins` | 參加者報到 |
| GET | `/api/sessions` | 查詢議程 |
| POST | `/api/sessions` | 新增場次 |
| PATCH | `/api/sessions/:id` | 修改場次 |
| POST | `/api/sessions/:id/cancel` | 取消場次 |
| POST | `/api/sessions/:id/restore` | 恢復已取消場次 |
| GET | `/api/sessions/events` | SSE 即時事件串流 |

注意事項：

Node.js 仍受記憶體、檔案描述符、反向代理 timeout、部署平台限制及廣播效率影響。CPU 密集工作不應直接阻塞 event loop。

目前已實作 `express-session` 搭配 PostgreSQL session store；密碼以 bcryptjs 比對雜湊值，登入時重新產生 session ID。參加者、報到及場次管理 API 由後端 session 取得操作者身分，不接受 client 傳入 `staffUserId`。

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
- 已完成 migration 001–006；Migration 006 放寬 `session_events.event_type`，加入 `session.restored`。
- 已於 Neon PostgreSQL 驗證資料表、索引、主鍵、外鍵及 CHECK constraints。
- 場次異動事件使用 `session_events` 持久化，不依賴 Node.js process 記憶體保存事件歷程。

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

目前已完成登入、參加者管理／報到、Admin 議程管理及公開議程；`ScheduleView.vue` 已整合 EventSource。Service Worker 已快取公開議程與必要前端資源，使用者已確認 Slow 4G 下公開議程可載入，並完成完全離線後重新整理、仍顯示快取議程的人工驗收。Router 登入初始化已調整為：公開頁面在離線驗證失敗時仍可繼續載入，受保護頁面仍要求正常驗證。報到 SSE 會更新其他工作人員目前頁面中已載入的票券狀態。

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
- Express 提供 API 與 SSE endpoint。
- Vite proxy 將 `/api` 請求轉送至 `http://localhost:3000`，避免開發時額外處理 CORS。

部署方式（已採用）：

- 執行 Vue production build。
- 評估由 Express 提供 `frontend/dist` 靜態檔案及 `/api` API、SSE endpoint。
- Express 與 PostgreSQL 透過環境變數連線。
- 已採用 Render Free Web Service，展示網址為 `https://conference-checkin-iyfg.onrender.com`，並連接既有 Neon PostgreSQL。Free plan 可能因閒置休眠；正式活動仍需評估常駐方案、容量及備援。公開議程 SSE 的長連線及重連仍需完整驗收；報到 SSE 的跨工作人員同步已由使用者在正式環境驗證。

目前以單一 Node.js instance 為實作基線。SSE 連線集合及 polling 機制存在於 Node.js process 內，因此尚不支援多 instance 間的即時事件廣播。

## 7. 即時更新：SSE

選擇 SSE 而非 WebSocket，因為本作業主要需求是伺服器將場次異動推送給參加者；參加者不需要透過同一條即時連線持續向伺服器傳送資料。工作人員發布異動使用一般 HTTP API。

### 7.1 事件資料與持久化

使用 PostgreSQL 的 `session_events` 保存場次異動事件。

主要欄位：

- `id`：BIGINT identity，作為事件 ID 及重連游標。
- `session_id`：對應場次。
- `event_type`：事件類型，限制為 `session.created`、`session.updated`、`session.cancelled`、`session.restored`。
- `payload`：JSONB，保存完整場次 snapshot。
- `published_by`：發布異動的工作人員 ID。
- `created_at`：事件建立時間。

事件 payload 使用完整場次 snapshot，而非僅保存異動欄位，讓接收端可以直接取得該次異動後的場次資料。

### 7.2 場次異動交易

新增、修改及取消場次時：

1. 開始 PostgreSQL transaction。
2. 取得共同的 transaction-level advisory lock。
3. 驗證工作人員存在及具有 admin 權限。
4. 更新場次資料及相關講者關聯。
5. 查詢完整場次 snapshot。
6. 在同一個 transaction 中新增 `session_events`。
7. COMMIT 成功後，才允許 SSE polling 讀取並推送事件。

所有場次發布交易使用相同的 advisory lock：

```sql
SELECT pg_advisory_xact_lock(20261228, 1);
```

使用 advisory lock 的原因：

PostgreSQL identity ID 的產生順序不必然等於 transaction commit 順序。如果不同 transaction 取得事件 ID 後，以不同順序提交，SSE 可能先推送較大的 ID，讓 client cursor 前進，進而漏掉稍後才提交的較小 ID。

因此，所有場次發布交易在更新資料及新增事件前先取得相同的 transaction-level advisory lock，並持有至 transaction 結束，使發布交易依序完成，避免事件 ID 順序與提交順序不一致。

`GET /api/sessions` 取得議程快照時也使用相同的 transaction-level advisory lock，並在同一 transaction 內讀取 snapshot 與 `MAX(session_events.id)` 作為 `eventCursor`。前端以此 cursor 建立 SSE 連線，避免快照與事件串流銜接時遺漏事件。此競爭條件仍需補上專項測試。

### 7.3 SSE 連線與事件推送

目前 endpoint：

```text
GET /api/sessions/events
```

實作方式：

- SSE client 連線資訊保存在 Node.js process 的 `eventClients` Set。
- 每個 client 各自保存 `lastEventId`，使用 BigInt 處理 BIGINT 游標。
- 伺服器每秒 polling PostgreSQL，查詢尚未送達的 `session_events`。
- 查詢依事件 ID 遞增排序，再依各 client 的游標決定是否推送。
- 使用 `eventPollingInProgress` 避免 polling 重疊執行。
- 新 client 在 polling 執行期間加入時，後續 polling 仍會取得尚未送達的事件。
- 連線建立時傳送 `connected` comment。
- 每 15 秒傳送 `keep-alive` comment，降低閒置連線被網路設備中斷的機率。
- client disconnect 時清除 heartbeat、移除連線；沒有 active clients 時停止 polling timer。

SSE response headers：

- `Content-Type: text/event-stream; charset=utf-8`
- `Cache-Control: no-cache, no-transform`
- `Connection: keep-alive`
- `X-Accel-Buffering: no`

### 7.4 斷線補送與事件游標

使用 SSE 標準的 `Last-Event-ID` header 作為重連游標。

- 初次連線由議程頁面提供 `after` query parameter，使用 `GET /api/sessions` 回傳的 `eventCursor`，只接收快照之後的事件。
- 若沒有提供 `Last-Event-ID` 及 `after`，伺服器才會從事件 ID 0 開始重播歷史事件。
- 有提供 `Last-Event-ID` 時，伺服器以該游標為準，只推送 ID 大於該游標的事件；此 header 優先於 `after`。
- `Last-Event-ID` 必須是有效的非負 BIGINT；格式錯誤或超出 BIGINT 範圍時回傳 HTTP 400。
- 瀏覽器透過 EventSource 自動重連時，會提供上次收到的事件 ID，伺服器依此補送後續事件。
- 事件資料保存在 PostgreSQL，因此 Node.js process 重啟後，仍可從資料庫讀取事件。

目前尚未實作事件保留期限及歷史事件清除機制。議程 snapshot 與事件游標已由 `GET /api/sessions` 在同一 transaction 中使用共用 advisory lock 取得，前端以回傳的 `eventCursor` 作為 SSE `after` 游標；競爭條件測試仍待補。

### 7.5 必須注意

- 事件必須先成功寫入資料庫，再進行推送，避免推送成功但資料未持久化。
- SSE handler 必須在 client disconnect 時清除連線資源。
- 目前以資料庫 polling 進行事件廣播，不依賴 Node.js 記憶體作為事件持久化來源。
- 初版單一 Node.js instance 可使用程序內連線集合進行即時廣播；資料庫事件仍是唯一持久化來源。
- 若改成多 instance，程序內廣播無法通知其他 instance，需評估 PostgreSQL LISTEN/NOTIFY 或訊息中介層。
- 需確認部署平台與反向代理支援長時間 HTTP response，並關閉不適當的 response buffering。

## 8. 報到一致性

報到成功與否由 PostgreSQL 決定，不由前端按鈕狀態決定。

資料模型：

- `attendees` 代表一個報名名額及其票券資料。
- `check_ins.attendee_id` 設定 UNIQUE，保證同一名額最多一筆報到紀錄。
- 報到時間及操作者保存在 `check_ins`。
- 同一張票券報到成功後，兩天活動期間均視為已報到，不追蹤每日進出。

實作使用原子 INSERT：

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

目前已實作 transaction、工作人員存在性檢查、票券存在性檢查及重複報到處理。首次報到與重複報到已手動驗證；同一票券真正併發 API 測試已由 CI #11 通過，8 個櫃台同時作業的負載測試仍待完成。

## 9. 環境變數與機密

目前使用的主要環境變數：

```dotenv
PORT=3000
DATABASE_URL=postgresql://...
```

Session-based authentication 使用 `SESSION_SECRET`；Render 部署透過環境變數提供該 secret，不將機密提交至 Repository。後續仍需定期檢視部署環境的安全設定。

- 實際 `.env` 不可提交 Git。
- Repository 提供 `.env.example`，只放變數名稱及假資料。
- Neon connection string、session secret、正式帳密不得寫入程式碼、README 或公開 AI 對話。
- 部署平台需設定相同名稱的環境變數。

## 10. 驗證狀態與計畫

| 項目 | 驗證方式 | 目前狀態 |
|---|---|---|
| Windows 環境可建置 | 安裝依賴、啟動前後端及 production build | 前後端已初始化；GitHub Actions CI #11 的前端 production build 已通過 |
| Express API | 呼叫 `/api/health` | 已驗證 |
| PostgreSQL 連線 | `npm run db:test` | 已驗證成功 |
| Migration | `npm run db:migrate` 執行兩次 | 已驗證 001–006 已套用；重複執行會略過已套用版本 |
| 參加者查詢 | 呼叫參加者搜尋及票券查詢 API | 已實作，已驗證 |
| 更換實際出席者 | 呼叫姓名修改 API，檢查目前資料及異動紀錄 | 已實作，已驗證 |
| 異動歷程查詢 | 測試有紀錄、無紀錄及不存在的票券 | 已實作，三種情境均已驗證 |
| 報到併發與 SSE | 同票券重複、8 張不同票券並行及報到事件補送 | GitHub Actions CI #98 全部通過；使用者已完成雙櫃台先後重複報到驗證，8 櫃台實機操作及耗時量測仍待人工驗收 |
| 議程查詢 API | 測試日期、房間及跨午夜場次篩選 | 已實作，已驗證 |
| 場次新增 API | 測試新增場次、資料驗證及權限 | 已實作，已驗證 |
| 場次修改 API | 測試修改欄位、講者關聯及權限 | 已實作，已驗證 |
| 場次取消 API | 測試取消、重複取消及權限 | 已實作，已驗證 |
| 場次異動交易 | 檢查場次更新與事件寫入的一致性 | 已實作於同一 transaction；正常流程已驗證 |
| 事件資料表 | 檢查 session_events 欄位、索引及約束 | Migration 已完成，資料表結構已驗證 |
| SSE 初次連線 | 不帶 Last-Event-ID，接收歷史事件 | 已手動驗證 |
| SSE 游標補送 | 帶 Last-Event-ID，僅接收後續事件 | 已手動驗證 |
| SSE 無效游標 | 使用無效 Last-Event-ID | 已手動驗證，回傳 HTTP 400 |
| SSE 斷線補送 | 斷線期間產生事件後重連 | 已手動驗證 |
| SSE heartbeat | 檢查 keep-alive comment | 已手動驗證 |
| SSE 多 client | 多個瀏覽器同時接收異動 | 尚未測試 |
| 伺服器重啟補送 | 重啟後依資料庫事件補送 | 設計支援，實際重啟測試待補 |
| 弱網路 | Chrome DevTools Slow 4G 與離線情境 | Slow 4G 議程載入及完全離線重新整理讀取快取均已由使用者驗收通過 |
| 前端 SSE 整合 | 使用 EventSource 接收及更新議程 | 報到即時同步已在正式環境驗收；使用者已確認斷線重連成功，多 client 長時間連線仍待補 |
| 登入與正式權限 | Session-based 登入及後端角色檢查 | 已實作並手動驗證 |
| DEMO 部署 | 驗證服務啟動、DB 連線、SSE 及環境變數 | 已部署；health check、公開議程及 40 場正式資料已確認；報到 SSE 同步及斷線重連已驗收 |

上述狀態區分自動化測試、人工驗收及尚待執行項目；不以單一功能的驗收結果推定其他情境也已通過。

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
| 2026-12-28 | 完成場次查詢及異動 API | 支援議程查詢、新增、修改、取消及工作人員權限檢查 |
| 2026-12-28 | 採用 PostgreSQL 持久化 SSE 事件 | 透過 `session_events` 保存事件，支援斷線後補送 |
| 2026-12-28 | 場次發布交易使用 advisory lock | 確保事件 ID 順序與 transaction commit 順序一致，避免 SSE 漏送 |
| 2026-12-28 | 完成 SSE polling 與 Last-Event-ID 補送 | 初版採單一 Node.js instance，每秒查詢資料庫並依 client 游標推送事件 |