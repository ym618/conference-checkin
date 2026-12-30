# 架構、資料模型與 API 規劃

> 本文件描述目前採用的系統架構、資料模型及業務 API 設計。資料庫欄位細節以 [`database-design.md`](database-design.md) 為準。本文會區分已完成的後端實作與尚未完成的規劃，避免將規劃內容視為已實作功能。

## 1. 架構概觀

```mermaid
flowchart LR
    P[參加者手機瀏覽器] -->|HTTPS：讀取議程| API[Express API]
    API -->|議程快照| P
    P <-->|SSE：場次異動| API
    S[工作人員手機／平板] -->|HTTPS：查詢、報到、發布異動| API
    API --> DB[(Neon PostgreSQL)]
    X[Excel 匯入資料] -.->|預計匯入流程| API
```

### 1.1 元件責任

- **Frontend**：Vue 3 + Vuetify 3，已完成登入、參加者查詢／管理、報到及 Admin 議程管理等主要介面，參加者議程頁已整合 SSE 即時更新。
- **Backend**：Node.js + Express 5，處理 REST API、資料交易、角色權限檢查及 SSE。
- **Database**：Neon PostgreSQL，保存參加者、票券、報到、工作人員、議程及異動事件。
- **SSE**：由 Backend 讀取 PostgreSQL 中已持久化的場次異動事件，提供即時更新及斷線補送。
- **Offline cache**：開發分支已加入 Service Worker，使用版本化 Cache Storage 快取公開議程 API 最近一次成功回應及必要前端資源；離線時顯示快取時間及非最新提示。更新版本時切換快取名稱，避免沿用舊版前端資源。
- **Excel 匯入**：預計提供報名資料匯入流程，目前尚未實作。

目前已完成 Session-based 工作人員登入、角色權限、參加者查詢／姓名更換／現場報名／報到、議程查詢、Admin 場次管理及 SSE 即時更新等主要功能。GitHub Actions CI #11 已通過後端整合測試與前端 production build；系統已部署至 Render，並連接既有 Neon PostgreSQL。8 個櫃台負載、弱網路、多 client 及正式環境 SSE 長連線驗收仍待完成。

## 2. 即時機制：SSE

### 2.1 選擇理由

場次異動主要是伺服器將更新送往參加者瀏覽器，資料流以單向推送為主；工作人員發布異動仍使用一般 HTTP API，因此 SSE 足以涵蓋主要需求。相較 WebSocket，不需為此需求額外建立雙向訊息協定。

### 2.2 初次載入及連線

目前採用議程快照搭配 SSE 的方式提供參加者即時更新，並以共同 advisory lock 保護快照與事件游標的銜接。

目前已實作：

1. 前端透過 `GET /api/sessions` 取得議程資料及 `eventCursor`，支援日期篩選。
2. 前端使用 `GET /api/sessions/events?after=<eventCursor>` 建立 SSE 連線。
3. 初次連線使用快照回傳的 `eventCursor` 作為 `after`；瀏覽器自動重連時使用 `Last-Event-ID`。
4. 後端維持 SSE 連線，並定期檢查資料庫是否有新事件。

仍待補強及驗證：

- 快照與 SSE eventCursor 銜接的競爭條件測試。
- 多 client、Backend 重啟及弱網路情境的完整驗收。

目前 `GET /api/sessions` 在同一 transaction 內取得共用 advisory lock、議程 snapshot 及 `MAX(session_events.id)`；前端以回傳的 `eventCursor` 建立 SSE 連線。

### 2.3 異動發布

目前已實作的流程：

1. `admin` 呼叫場次異動 API。
2. Backend 驗證工作人員帳號及角色，並驗證輸入資料。
3. 在同一個 PostgreSQL transaction 中更新 `sessions`／`session_speakers`，並新增 `session_events`。
4. 發布交易取得共同的 transaction-level advisory lock，確保事件 ID 順序與交易提交順序一致。
5. Transaction commit 成功後，SSE polling 機制即可讀取新事件並傳送給連線中的參加者。
6. 若 transaction 失敗，場次資料及事件紀錄都會 rollback，不會產生未成功保存的事件。

目前場次事件類型：

- `session.created`
- `session.updated`
- `session.cancelled`
- `session.restored`

事件 payload 保存異動後的完整場次 snapshot，包含場次資料、會議室及講者資訊。

目前實作使用以下 advisory lock：

```sql
SELECT pg_advisory_xact_lock(20261228, 1);
```

所有場次新增、修改、取消及恢復交易均使用同一把 lock，並持有至 transaction 結束。議程快照查詢也使用同一把 lock，在同一 transaction 內讀取場次資料及事件最大 ID，確保兩者對應。

### 2.4 斷線補送

目前已實作：

- 每個 SSE event 使用 `session_events.id` 作為持久化事件 ID。
- 瀏覽器自動重連時會帶上 `Last-Event-ID`。
- 後端依事件 ID 順序補送尚未收到的事件。
- `Last-Event-ID` 必須是有效的非負 BIGINT，否則回傳 HTTP 400 `INVALID_LAST_EVENT_ID`。
- 每個 SSE client 維護自己的事件游標。
- 後端每秒查詢 PostgreSQL，依各 client 的游標傳送尚未收到的事件。
- 每 15 秒傳送 heartbeat，維持連線。
- client disconnect 時會清除連線及相關資源。

目前尚未實作：

- 前端依事件 ID 去重及套用事件的額外防護。
- 事件游標失效時重新取得完整議程快照的流程。
- 事件保留期限及過期游標處理策略。

初次連線可使用 `after` query parameter 指定快照游標；瀏覽器自動重連時，`Last-Event-ID` 優先於 `after`。若兩者皆未提供，後端從 ID `0` 開始重播歷史事件。

### 2.5 風險與替代方案

- SSE 需要部署環境允許長連線，需確認反向代理 buffering、timeout 與連線數設定。
- 伺服器必須處理 client disconnect 及 heartbeat。
- 初版以單一 Node.js instance 為目標；程序內連線集合只負責管理 SSE clients，不是事件的唯一儲存來源。
- 事件資料持久化於 PostgreSQL，因此即使 SSE client 暫時斷線，仍可依事件 ID 補送。
- 目前透過 polling 取得新事件，尚未使用 PostgreSQL LISTEN/NOTIFY。
- 若未來改成多 instance，需評估 PostgreSQL LISTEN/NOTIFY 或訊息中介層。
- 若部署平台不適合 SSE，可改用具事件游標的輪詢方案；不可只查最新一筆而漏掉中間異動。

## 3. 資料模型

完整欄位、型別、外鍵及約束見 [`database-design.md`](database-design.md)。本節說明各資料表責任，避免在多份文件重複維護欄位定義。

| 資料表 | 責任 | 重要關係／約束 |
|---|---|---|
| `companies` | 公司主檔 | `attendees.company_id` 參照；公司名稱不設唯一限制 |
| `attendees` | 一個報名名額及其票券、實際出席者資料 | `company_id` 參照 `companies`；`ticket_code` UNIQUE |
| `attendee_changes` | 記錄同公司更換實際出席者 | 參照 `attendees` 及執行操作的 `staff_users` |
| `check_ins` | 保存一次性報到結果 | `attendee_id` UNIQUE，確保一個名額最多報到一次 |
| `staff_users` | 工作人員帳號及角色 | `username` UNIQUE；`role` 為 `admin` 或 `staff` |
| `rooms` | 會議廳資料 | 場次參照會議廳 |
| `speakers` | 講者資料 | 與場次透過 `session_speakers` 關聯 |
| `sessions` | 場次目前狀態 | 參照 `rooms`；取消以 `status` 表示 |
| `session_speakers` | 場次與講者多對多關聯 | 複合主鍵 `(session_id, speaker_id)` |
| `session_events` | 持久化場次異動事件 | `id` 為遞增事件游標；`payload` 保存完整場次 snapshot |
| `schema_migrations` | Migration 執行紀錄 | 以 migration filename 作為版本識別 |

Migration 001～006 已完成，主要資料表、索引、約束及 `session.restored` event type 已建立；Migration 006 已套用，不可重複手動執行。

### 3.1 報名名額與實際出席者

`attendees` 代表一個報名名額及其票券資料，不再使用獨立的 `registrations` 資料表。資料至少保留：

- `registered_name`：原始報名姓名。
- `name`：目前實際出席者姓名。
- `company_id`：所屬公司。
- `ticket_code`：該名額的唯一票券識別碼。

同公司更換實際出席者時，保留 `attendees.id`、`company_id` 及 `ticket_code`，更新實際出席者資料，並新增 `attendee_changes` 稽核紀錄。不得將票券轉給其他公司。

目前已實作姓名更換 API，並手動驗證原始姓名、目前姓名及更換歷程均正確保存。公司歸屬由現場人員確認，系統不額外驗證。

現場報名由已登入的 `staff` 或 `admin` 建立；API 會以公司名稱（不區分大小寫）沿用既有公司，若查無則建立公司，再新增 attendee 名額及唯一票券代碼。建立報名不會自動報到，櫃台需確認資料後再執行既有報到流程。

票券明細頁以 `qrcode-generator` 將票券編號產生為可下載的 QR Code；櫃台使用 `qr-scanner` 透過裝置後置相機掃描，辨識成功後僅開啟票券明細，不直接報到。相機權限及 HTTPS 為瀏覽器掃描的必要條件。

### 3.2 報到

`check_ins` 保存報到成功紀錄，不將報到狀態放在 `attendees` 或建立多筆報到事件取代唯一狀態。

- `check_ins.attendee_id` 設 UNIQUE。
- 首次報到成功建立一筆紀錄。
- 第二次及併發報到不得建立第二筆紀錄。
- 活動兩天共用同一筆報到紀錄，不按日重置。

目前已實作報到 API，使用 `INSERT ... ON CONFLICT DO NOTHING` 處理重複報到。GitHub Actions CI #11 已執行同一票券的真正併發 API 測試，驗證一個請求回傳 HTTP 201、另一個回傳 HTTP 409，且資料庫最終只有一筆 `check_ins`；8 個櫃台同時作業的負載測試仍待完成。

### 3.3 工作人員角色

- `staff`：查詢參加者、修改實際出席者、建立現場報名及執行報到。
- `admin`：具有 `staff` 的全部權限，另可發布場次異動及查閱異動歷程。
- 所有權限都必須在 API 端驗證。

目前已建立 `staff_users` 及角色欄位，並實作 Session-based 登入、登出、目前使用者查詢及 API 角色檢查。場次新增、修改、取消及恢復僅允許 `admin`；參加者及報到操作要求登入。

### 3.4 場次事件

`session_events` 是持久化事件紀錄，也是 SSE 斷線補送依據。場次目前狀態仍以 `sessions` 及其關聯資料為準。

- `session_events.id` 使用遞增 BIGINT identity，作為 SSE event ID。
- `event_type` 限定 `session.created`、`session.updated`、`session.cancelled` 及 `session.restored`。
- `payload` 使用 JSONB，保存異動後的完整場次 snapshot。
- `session_id` 及 `published_by` 分別參照場次及發布者。
- 事件資料與場次更新在同一個 transaction 中完成。
- 場次新增、修改、取消及恢復交易使用共同 advisory lock，避免事件 ID 順序與 transaction commit 順序不一致；議程 snapshot 也使用同一把 lock 取得對應 eventCursor。

目前已完成事件建立、持久化、SSE 推送及單筆斷線補送的手動測試；多事件補送及快照游標競爭條件仍需補測。

## 4. API 規劃與實作狀態

以下列出目前已實作的 API，以及尚未完成的規劃。工作人員 API 使用 session-based authentication。

### 4.1 公開議程及 SSE

| Method | Endpoint | 狀態 | 說明 |
|---|---|---|---|
| GET | `/api/sessions` | 已實作 | 取得議程資料，支援 `date`、`roomId` 篩選 |
| GET | `/api/sessions/events` | 已實作 | SSE 即時異動串流，支援 `Last-Event-ID` |
| GET | `/api/sessions/:id` | 尚未實作 | 取得單一場次資料（若頁面需要） |

`GET /api/sessions` 回傳場次、會議室、講者資料及 `eventCursor`，日期篩選使用 `Asia/Taipei` 當地日期。取得 snapshot 與 cursor 時使用共用 advisory lock 及同一 transaction。

`GET /api/sessions/events` 使用 `Last-Event-ID` 或初次連線的 `after` query parameter 作為補送游標；`Last-Event-ID` 優先。若兩者皆未提供，從 ID `0` 開始重播事件。

### 4.2 工作人員登入

| Method | Endpoint | 權限 | 狀態 | 說明 |
|---|---|---|---|---|
| POST | `/api/auth/login` | 公開 | 已實作 | 工作人員登入，建立 session |
| POST | `/api/auth/logout` | 已登入 | 已實作 | 登出並銷毀 session |
| GET | `/api/auth/me` | 已登入 | 已實作 | 取得目前登入者及角色 |

正式登入使用 `express-session` 與 PostgreSQL session store；密碼以 bcryptjs 比對雜湊值，登入時重新產生 session ID。

### 4.3 參加者查詢與報到

目前已實作的路徑：

| Method | Endpoint | 狀態 | 說明 |
|---|---|---|---|
| GET | `/api/attendees` | 已實作 | 搜尋參加者，使用 `q` 查詢姓名、原始姓名、電話、票券編號及公司名稱 |
| GET | `/api/attendees/:ticketCode` | 已實作 | 依票券識別碼查詢名額及報到狀態 |
| PATCH | `/api/attendees/:ticketCode/name` | 已實作 | 更新實際出席者姓名並新增更換紀錄 |
| GET | `/api/attendees/:ticketCode/changes` | 已實作 | 查閱姓名更換歷程 |
| POST | `/api/check-ins` | 已實作 | 執行報到，使用資料庫唯一限制處理重複報到 |

尚未實作的規劃：

| Method | Endpoint | 權限 | 說明 |
|---|---|---|---|
| POST | `/api/attendees/on-site` | `staff`、`admin` | 建立現場報名；公司名稱及姓名必填、手機選填；沿用或建立公司並產生票券代碼 |

參加者查詢、姓名更換及報到 API 均要求登入，操作者身分由後端 session 取得。

### 4.4 Admin 議程管理資料

| Method | Endpoint | 狀態 | 說明 |
|---|---|---|---|
| GET | `/api/rooms` | 已實作 | 取得會議室清單，限 Admin |
| GET | `/api/speakers` | 已實作 | 取得講者清單，限 Admin |

場次新增及修改由後端驗證會議室與講者 ID。活動日期限定 2026/12/28、2026/12/29，每天僅允許八個固定時段；新增及修改 API 都會驗證最終日期與時段，無效組合回傳 HTTP 400 `INVALID_CONFERENCE_SLOT`。

### 4.5 場次異動（僅 admin）

目前已實作的路徑：

| Method | Endpoint | 狀態 | 說明 |
|---|---|---|---|
| POST | `/api/sessions` | 已實作 | 新增場次並建立 `session.created` 事件 |
| PATCH | `/api/sessions/:id` | 已實作 | 修改場次並建立 `session.updated` 事件 |
| POST | `/api/sessions/:id/cancel` | 已實作 | 取消場次並建立 `session.cancelled` 事件 |
| POST | `/api/sessions/:id/restore` | 已實作 | 恢復已取消場次並建立 `session.restored` 事件 |

目前 API 已實作 `admin` 角色檢查，`staff` 無法發布場次異動。已手動驗證新增、修改、取消、恢復、重複取消、恢復正常場次及權限拒絕等情境。

尚未實作：

| Method | Endpoint | 權限 | 說明 |
|---|---|---|---|
| GET | `/api/sessions/events/history` | `admin` | 查閱已發布異動歷程的獨立查詢 API |

目前事件資料可由資料庫查詢，SSE API 則提供事件串流；尚未提供獨立的工作人員異動歷程查詢介面。

## 5. 報到 API 的競爭控制

不可採用「先查詢未報到，再由應用程式直接寫入」而沒有資料庫競爭控制的做法。

目前實作以單一 INSERT 搭配 `UNIQUE(attendee_id)`：

```sql
INSERT INTO check_ins (attendee_id, checked_in_by)
SELECT id, $2
FROM attendees
WHERE ticket_code = $1
ON CONFLICT (attendee_id) DO NOTHING
RETURNING id, attendee_id, checked_in_at, checked_in_by;
```

- 回傳一筆資料：本次報到成功。
- 沒有回傳資料：再查詢票券是否存在及是否已報到，區分「查無票券」與「已報到」。
- 不同票券可同時報到。
- 若還需寫入其他稽核資料，應在同一 transaction 完成。

首次報到及重複報到已手動驗證；同票券真正併發 API 測試已由 GitHub Actions CI #11 通過。8 個櫃台同時作業的負載測試仍待完成。

## 6. 安全與資料處理

- QR Code 不應直接包含姓名、手機等個資。
- 工作人員查詢、報到及資料修改 API 必須要求登入；目前已使用 session-based authentication。
- 操作者 ID 由後端已驗證的 session user 取得，不接受 client 自行指定操作者 ID。
- 搜尋結果只回傳櫃台辨識所需欄位。
- 密碼需使用適當的單向雜湊，不可明文儲存。
- 場次異動發布權限必須由後端檢查，不能只依賴前端顯示控制。
- 匯入 Excel 時需驗證欄位、格式及重複資料，並回報匯入結果；目前尚未實作。
- 資料庫查詢使用 parameterized query，不可直接串接使用者輸入。
- 時間欄位使用明確時區策略；資料庫保存 `TIMESTAMPTZ`，活動畫面以台灣時間顯示。
