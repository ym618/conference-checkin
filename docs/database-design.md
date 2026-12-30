# Database Design

> 狀態：實作基線（Implementation baseline），主要資料表及約束已完成驗證
> Database：PostgreSQL（Neon）
> Driver：Node.js `pg`
> Migration：原生 SQL

## 1. 設計原則

本系統的資料模型以研討會報名名額為核心，而不是以自然人為核心。

主要考量：

- 一筆報名代表一個參加名額及一張唯一票券。
- 同公司可以更換實際出席者，但不會因此產生新的報名名額或票券。
- 報到一次後，兩天活動期間皆有效，不追蹤每日進出場紀錄。
- 同一張票券只能成功報到一次，由 PostgreSQL 約束及交易保證。
- 場次異動必須持久化，作為 SSE 即時推送及斷線補送的依據。
- 工作人員角色及權限由後端檢查；目前使用 Session-based authentication，操作者 ID 由已驗證的 session 取得。

## 2. 資料表總覽

第一版建立 10 張主要資料表：

| 資料表 | 用途 |
|---|---|
| `companies` | 公司基本資料 |
| `attendees` | 報名名額及目前實際出席者 |
| `attendee_changes` | 更換出席者的歷程 |
| `check_ins` | 每個報名名額唯一的報到紀錄 |
| `staff_users` | 工作人員帳號及角色 |
| `rooms` | 會議廳資料 |
| `speakers` | 講者資料 |
| `sessions` | 場次資料 |
| `session_speakers` | 場次與講者的多對多關聯 |
| `session_events` | 場次異動事件及 SSE 補送依據 |

另外，系統會建立 `schema_migrations`，記錄已執行的 migration。這是資料庫版本管理用的系統資料表，不屬於業務資料模型。

## 3. 資料表設計

### 3.1 companies

公司基本資料。

| 欄位 | 型別 | 約束 | 說明 |
|---|---|---|---|
| `id` | BIGINT | PK, IDENTITY | 公司 ID |
| `name` | VARCHAR(200) | NOT NULL | 公司名稱 |
| `created_at` | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | 建立時間 |
| `updated_at` | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | 更新時間 |

公司名稱暫不設 UNIQUE，避免同名公司或資料匯入時的命名差異造成不必要限制。

### 3.2 attendees

每筆資料代表一個報名名額及其對應票券，而不是一個永久綁定的自然人。

| 欄位 | 型別 | 約束 | 說明 |
|---|---|---|---|
| `id` | BIGINT | PK, IDENTITY | 報名名額 ID |
| `company_id` | BIGINT | FK, NOT NULL | 所屬公司 |
| `registered_name` | VARCHAR(100) | NOT NULL | 原始報名姓名 |
| `name` | VARCHAR(100) | NOT NULL | 目前實際出席者姓名 |
| `phone` | VARCHAR(30) | NULL | 聯絡手機 |
| `ticket_code` | VARCHAR(50) | UNIQUE, NOT NULL | 唯一票券識別碼 |
| `created_at` | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | 建立時間 |
| `updated_at` | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | 更新時間 |

設計考量：

- `registered_name` 保留原始報名資料。
- `name` 表示目前實際出席者，允許同公司更換時更新。
- 更換出席者不改變 `company_id`、`ticket_code` 或 `id`。
- 不以姓名或手機作為唯一鍵，避免同名或同一人多次報名造成問題。
- `ticket_code` 必須唯一，作為票券識別依據。

### 3.3 attendee_changes

記錄實際出席者姓名變更歷程。

| 欄位 | 型別 | 約束 | 說明 |
|---|---|---|---|
| `id` | BIGINT | PK, IDENTITY | 變更紀錄 ID |
| `attendee_id` | BIGINT | FK, NOT NULL | 對應報名名額 |
| `old_name` | VARCHAR(100) | NOT NULL | 變更前姓名 |
| `new_name` | VARCHAR(100) | NOT NULL | 變更後姓名 |
| `changed_at` | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | 變更時間 |
| `changed_by` | BIGINT | FK | 執行變更的工作人員 |

每次更換姓名時，應在同一筆交易中更新 `attendees.name` 並新增 `attendee_changes`，避免目前資料與稽核紀錄不一致。

### 3.4 check_ins

每個報名名額最多只能有一筆成功報到紀錄。

| 欄位 | 型別 | 約束 | 說明 |
|---|---|---|---|
| `id` | BIGINT | PK, IDENTITY | 報到紀錄 ID |
| `attendee_id` | BIGINT | FK, UNIQUE, NOT NULL | 報名名額 |
| `checked_in_at` | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | 報到時間 |
| `checked_in_by` | BIGINT | FK | 執行報到的工作人員 |

重要設計：

- `UNIQUE(attendee_id)` 保證同一名額不能建立第二筆成功報到紀錄。
- 不建立每日進出紀錄，因為客戶已確認報到一次後，兩天皆有效。
- 第二天再次查驗只需確認已有報到紀錄，不應再次寫入。
- 不存在的票券、已報到、首次報到應回傳不同結果。

併發處理應由資料庫約束保證，而不是依賴前端停用按鈕。

### 3.5 staff_users

工作人員帳號及角色。

| 欄位 | 型別 | 約束 | 說明 |
|---|---|---|---|
| `id` | BIGINT | PK, IDENTITY | 工作人員 ID |
| `username` | VARCHAR(100) | UNIQUE, NOT NULL | 登入帳號 |
| `password_hash` | VARCHAR(255) | NOT NULL | 密碼雜湊 |
| `role` | VARCHAR(20) | NOT NULL, CHECK | `admin` 或 `staff` |
| `created_at` | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | 建立時間 |
| `updated_at` | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | 更新時間 |

角色定義：

- `admin`：查詢、修改報到資料、執行報到、發布場次異動。
- `staff`：查詢、修改報到資料、執行報到，不可發布場次異動。

初版不開放公開註冊。帳號由管理流程建立，不在 migration 中寫入明文密碼或假管理員帳號。

目前已實作 Session-based 登入驗證，使用 `express-session` 搭配 PostgreSQL session store；登入密碼以 bcryptjs 比對雜湊值，登入時重新產生 session ID。API 操作者 ID 由後端 session 取得，不接受 client 傳入 `staffUserId`。

### 3.6 rooms

會議廳資料。

| 欄位 | 型別 | 約束 | 說明 |
|---|---|---|---|
| `id` | BIGINT | PK, IDENTITY | 會議廳 ID |
| `name` | VARCHAR(100) | UNIQUE, NOT NULL | 會議廳名稱 |

### 3.7 speakers

講者資料。

| 欄位 | 型別 | 約束 | 說明 |
|---|---|---|---|
| `id` | BIGINT | PK, IDENTITY | 講者 ID |
| `name` | VARCHAR(100) | NOT NULL | 講者姓名 |
| `title` | VARCHAR(200) | NULL | 職稱 |
| `company` | VARCHAR(200) | NULL | 所屬公司 |

### 3.8 sessions

研討會場次資料。

| 欄位 | 型別 | 約束 | 說明 |
|---|---|---|---|
| `id` | BIGINT | PK, IDENTITY | 場次 ID |
| `title` | VARCHAR(200) | NOT NULL | 場次標題 |
| `description` | TEXT | NULL | 場次說明 |
| `room_id` | BIGINT | FK, NOT NULL | 所在會議廳 |
| `starts_at` | TIMESTAMPTZ | NOT NULL | 開始時間 |
| `ends_at` | TIMESTAMPTZ | NOT NULL | 結束時間 |
| `status` | VARCHAR(20) | NOT NULL, CHECK | `scheduled` 或 `cancelled` |
| `updated_at` | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | 更新時間 |

活動時間以明確時區儲存，前端顯示使用台灣時間。API 目前限制活動日期為 2026/12/28、2026/12/29，並限制為每日八個固定時段；此規則由後端驗證，不是資料庫 CHECK constraint。

場次更新時由 API 明確設定 `updated_at`，不依賴資料庫自動更新。場次取消後可由 Admin 恢復，狀態由 `cancelled` 改回 `scheduled`，並寫入 `session.restored` 事件。

### 3.9 session_speakers

場次與講者的多對多關聯。

| 欄位 | 型別 | 約束 | 說明 |
|---|---|---|---|
| `session_id` | BIGINT | PK, FK | 場次 ID |
| `speaker_id` | BIGINT | PK, FK | 講者 ID |

使用 `(session_id, speaker_id)` 複合主鍵，避免同一講者重複掛在同一場次。

外鍵使用 `ON DELETE CASCADE`，刪除場次或講者時會一併刪除對應關聯紀錄。

### 3.10 session_events

持久化記錄場次異動，供 SSE 推送、重連補送及異動歷程查詢使用。

| 欄位 | 型別 | 約束 | 說明 |
|---|---|---|---|
| `id` | BIGINT | PK, IDENTITY | 遞增事件 ID |
| `session_id` | BIGINT | FK, NOT NULL | 發生異動的場次 |
| `event_type` | VARCHAR(50) | NOT NULL, CHECK | 異動類型 |
| `payload` | JSONB | NOT NULL, CHECK | 異動後的完整場次資料 |
| `published_by` | BIGINT | FK, NOT NULL | 發布異動的工作人員 |
| `created_at` | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | 事件建立時間 |

目前允許的事件類型：

- `session.created`
- `session.updated`
- `session.cancelled`
- `session.restored`

約束：

- `event_type` 透過 CHECK 限制為上述四種事件。
- `payload` 透過 `jsonb_typeof(payload) = 'object'` 確保內容為 JSON object。
- `session_id` 與 `published_by` 均有外鍵約束。

`payload` 保存異動後的完整場次 snapshot，包含場次資料、會議廳及講者資訊，供前端收到 SSE 事件後更新議程。

索引：

- Primary Key `id`：支援依事件 ID 遞增查詢及 SSE 重連補送。
- `idx_session_events_session_id`：支援查詢特定場次的異動歷程。
- `idx_session_events_published_by`：支援依發布者查詢異動紀錄。

事件 ID 同時作為 SSE event ID 及重連游標。場次資料更新與事件寫入必須在同一筆交易內完成，只有交易成功提交後才能推送 SSE。

## 4. 資料表關聯

```mermaid
erDiagram
    companies ||--o{ attendees : has
    attendees ||--o| check_ins : checked_in
    attendees ||--o{ attendee_changes : changes
    staff_users ||--o{ check_ins : performs
    staff_users ||--o{ attendee_changes : performs

    rooms ||--o{ sessions : hosts
    sessions ||--o{ session_speakers : has
    speakers ||--o{ session_speakers : participates
    sessions ||--o{ session_events : generates
    staff_users ||--o{ session_events : publishes
```

`session_events` 是場次異動的獨立事件紀錄，與場次目前狀態分開保存。

目前 `session_events` 沒有設定 `ON DELETE CASCADE`，避免刪除場次時連帶刪除事件歷程。

## 5. 關鍵交易與一致性

### 5.1 報到

報到應由資料庫原子性保證：

1. 根據 `ticket_code` 找到報名名額。
2. 嘗試新增 `check_ins`。
3. 利用 `UNIQUE(attendee_id)` 防止併發請求重複成功。
4. 若新增成功，回傳報到成功。
5. 若發生唯一限制衝突，回傳已報到。
6. 若票券不存在，回傳查無票券。

使用 `INSERT ... ON CONFLICT DO NOTHING RETURNING`，避免先查詢再寫入所造成的競爭條件。

### 5.2 更換出席者

1. 確認目前工作人員具有報到管理權限。
2. 確認新出席者屬於同一公司。
3. 更新 `attendees.name`。
4. 寫入 `attendee_changes`。
5. 兩項操作在同一筆交易中完成。

不得更換 `company_id` 或 `ticket_code`，也不允許代理代領。

### 5.3 場次異動

1. 驗證工作人員為 `admin`。
2. 開始資料庫交易。
3. 取得共同的 transaction-level advisory lock。
4. 更新 `sessions` 或相關講者關聯。
5. 查詢異動後的完整場次 snapshot。
6. 新增 `session_events`。
7. Commit 成功後才允許 SSE polling 讀取並推送事件。

所有場次發布交易使用相同的 advisory lock：

```sql
SELECT pg_advisory_xact_lock(20261228, 1);
```

這個 lock 用來確保場次發布交易依序完成，避免 PostgreSQL identity event ID 的產生順序與 transaction commit 順序不一致，導致 SSE client 推進游標後漏掉較晚提交的事件。

場次資料更新與事件寫入必須在同一筆 transaction 中完成，避免資料已更新但事件沒有寫入，或事件已寫入但資料更新失敗。

議程快照查詢也會取得相同的 advisory lock，並在同一 transaction 中讀取場次 snapshot 及 `MAX(session_events.id)` 作為 `eventCursor`。前端使用該 cursor 呼叫 SSE endpoint 的 `after` query parameter；這可銜接快照查詢期間及 SSE 連線建立前後的場次事件。快照與事件游標競爭條件仍應補上專項測試。

## 6. Migration 管理

Migration 使用原生 SQL，不使用 ORM。

目錄：

```text
backend/
├── database/
│   └── migrations/
│       ├── 001_create_companies_and_staff_users.sql
│       ├── 002_create_attendees_and_check_ins.sql
│       ├── 003_create_conference_schedule.sql
│       ├── 004_create_session_events.sql
│       ├── 005_create_sessions.sql
│       └── 006_allow_session_restored_event.sql
└── src/
    ├── db.js
    └── migrate.js
```

`schema_migrations` 記錄已執行的 migration 檔名及執行時間。

每個 migration 必須在 transaction 中執行，只有 SQL 成功且版本紀錄寫入後才算完成。已執行的 migration 不重複執行；不自動執行 down migration。

目前 migration 狀態：

| Migration | 建立資料表 | 狀態 |
|---|---|---|
| 001 | `companies`、`staff_users` | 已完成並驗證 |
| 002 | `attendees`、`attendee_changes`、`check_ins` | 已完成並驗證 |
| 003 | `rooms`、`speakers`、`sessions`、`session_speakers` | 已完成並驗證 |
| 004 | `session_events` | 已完成並驗證 |
| 005 | `session`（PostgreSQL session store） | 已完成並驗證 |
| 006 | 允許 `session.restored` event type | 已完成並驗證 |

## 7. 索引與約束原則

目前主要 UNIQUE、PRIMARY KEY 及索引如下：

- `companies.id`：Primary Key。
- `attendees.id`：Primary Key。
- `attendees.ticket_code`：UNIQUE。
- `attendee_changes.id`：Primary Key。
- `check_ins.id`：Primary Key。
- `check_ins.attendee_id`：UNIQUE。
- `staff_users.id`：Primary Key。
- `staff_users.username`：UNIQUE。
- `rooms.id`：Primary Key。
- `rooms.name`：UNIQUE。
- `speakers.id`：Primary Key。
- `sessions.id`：Primary Key。
- `session_speakers`：`(session_id, speaker_id)` 複合主鍵。
- `sessions.starts_at`：依 migration 建立索引，支援議程時間查詢。
- `session_events.id`：Primary Key。
- `session_events.session_id`：`idx_session_events_session_id`。
- `session_events.published_by`：`idx_session_events_published_by`。

其他 CHECK constraints：

- `staff_users.role`：限制為 `admin` 或 `staff`。
- `sessions.status`：限制為 `scheduled` 或 `cancelled`。
- `session_events.event_type`：限制為 `session.created`、`session.updated`、`session.cancelled` 或 `session.restored`。
- `session_events.payload`：必須為 JSON object。

所有外鍵應明確定義，避免留下孤兒資料。

索引及約束以實際 SQL migration 為準，避免未經查詢需求驗證而過度建立。

## 8. 實作狀態

| 項目 | 狀態 |
|---|---|
| PostgreSQL / Neon 連線 | 已驗證 |
| `pg` connection pool | 已建立 |
| Migration runner | 已完成並驗證 |
| Migration 001–006 | 已完成並驗證 |
| `companies` | 已建立 |
| `staff_users` | 已建立 |
| `attendees` | 已建立 |
| `attendee_changes` | 已建立 |
| `check_ins` | 已建立 |
| `rooms` | 已建立 |
| `speakers` | 已建立 |
| `sessions` | 已建立 |
| `session_speakers` | 已建立 |
| `session_events` | 已建立 |
| 參加者查詢及票券查詢 API | 已實作並驗證 |
| 更換出席者及異動歷程 API | 已實作並驗證 |
| 報到 API | 已實作，首次及重複報到已驗證 |
| 議程查詢 API | 已實作並驗證 |
| 場次新增、修改、取消及恢復 API | 已實作並驗證 |
| 場次發布權限檢查 | 已實作並驗證 |
| 場次資料及事件同一交易 | 已實作 |
| SSE 即時事件推送 | 已實作並手動驗證 |
| SSE Last-Event-ID 補送 | 已實作並手動驗證 |
| SSE 無效游標處理 | 已實作並手動驗證 |
| SSE 斷線補送 | 已實作並手動驗證 |
| SSE 多 instance 廣播 | 尚未支援 |
| Session-based 登入驗證 | 已實作並手動驗證 |
| 併發報到測試 | CI #98 已通過同票券併發及 8 張不同票券並行報到 |
| SSE 多 client 壓力測試 | 尚未完成 |

本文件描述目前實際資料模型及實作狀態。API、交易及 SSE 的驗證狀態以實際測試結果為準。
