# 架構、資料模型與 API 規劃

> 本文件描述目前採用的系統架構與業務 API 設計。資料庫欄位細節以 [`database-design.md`](database-design.md) 為準。除已明確標示已完成的基礎 API 外，其餘均為規劃，不能視為已實作。

## 1. 架構概觀

```mermaid
flowchart LR
    P[參加者手機瀏覽器] -->|HTTPS：讀取議程| API[Express API]
    API -->|議程快照| P
    P <-->|SSE：場次異動| API
    S[工作人員手機／平板] -->|HTTPS：登入、查詢、報到、發布異動| API
    API --> DB[(Neon PostgreSQL)]
    X[Excel 匯入資料] -->|匯入流程| API
```

### 1.1 元件責任

- **Frontend**：Vue 3 + Vuetify 3，提供參加者議程及工作人員操作介面。
- **Backend**：Node.js + Express 5，處理 REST API、登入驗證、角色權限、資料交易及 SSE。
- **Database**：Neon PostgreSQL，保存參加者、票券、報到、工作人員、議程及異動事件。
- **SSE**：由 Backend 將已持久化的場次異動推送至參加者瀏覽器。

## 2. 即時機制：SSE

### 2.1 選擇理由

場次異動主要是伺服器將更新送往參加者瀏覽器，資料流以單向推送為主；工作人員發布異動仍使用一般 HTTP API，因此 SSE 足以涵蓋主要需求。相較 WebSocket，不需為此需求額外建立雙向訊息協定。

### 2.2 初次載入及連線

1. 前端呼叫 `GET /api/agenda` 取得完整議程快照。
2. 回應包含快照資料及建立快照時的最新事件 ID。
3. 前端以 `EventSource` 連線至 `GET /api/agenda/events?after={eventId}`。
4. 後端依游標送出之後的事件，並維持連線以推送新事件。

### 2.3 異動發布

1. `admin` 呼叫場次異動 API。
2. Backend 驗證登入狀態、角色及輸入資料。
3. 在同一個 PostgreSQL transaction 中更新 `sessions`／`session_speakers`，並新增 `session_events`。
4. Transaction commit 成功後，Backend 將事件推送給目前連線的參加者。
5. 若 transaction 失敗，不得推送未成功保存的事件。

### 2.4 斷線補送

- 每個 SSE event 使用 `session_events.id` 作為持久化事件 ID。
- 瀏覽器自動重連時會帶上 `Last-Event-ID`。
- 後端依事件 ID 順序補送尚未收到的事件。
- 初次連線可使用 `after` query parameter 指定議程快照的游標。
- 若游標無效、事件已超出保留範圍或無法確認事件連續性，回傳需要重新同步的訊號，由前端重新取得完整議程快照。
- 前端應依事件 ID 去重，避免重連或補送時重複套用。

### 2.5 風險與替代方案

- SSE 需要部署環境允許長連線，需確認反向代理 buffering、timeout 與連線數設定。
- 伺服器必須處理 client disconnect 及 heartbeat。
- 初版以單一 Node.js instance 為目標；程序內連線集合只負責即時廣播，不是事件的唯一儲存來源。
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
| `staff_users` | 工作人員登入及角色 | `username` UNIQUE；`role` 為 `admin` 或 `staff` |
| `rooms` | 會議廳資料 | 場次參照會議廳 |
| `speakers` | 講者資料 | 與場次透過 `session_speakers` 關聯 |
| `sessions` | 場次目前狀態 | 參照 `rooms`；取消以 `status` 表示 |
| `session_speakers` | 場次與講者多對多關聯 | 複合主鍵 `(session_id, speaker_id)` |
| `session_events` | 持久化場次異動事件 | `id` 為遞增事件游標；`payload` 保存事件內容 |
| `schema_migrations` | Migration 執行紀錄 | 以 migration filename 作為版本識別 |

### 3.1 報名名額與實際出席者

`attendees` 代表一個報名名額及其票券資料，不再使用獨立的 `registrations` 資料表。資料至少保留：

- `registered_name`：原始報名姓名。
- `name`：目前實際出席者姓名。
- `company_id`：所屬公司。
- `ticket_code`：該名額的唯一票券識別碼。

同公司更換實際出席者時，保留 `attendees.id`、`company_id` 及 `ticket_code`，更新實際出席者資料，並新增 `attendee_changes` 稽核紀錄。不得將票券轉給其他公司。

### 3.2 報到

`check_ins` 保存報到成功紀錄，不將報到狀態放在 `attendees` 或建立多筆報到事件取代唯一狀態。

- `check_ins.attendee_id` 設 UNIQUE。
- 首次報到成功建立一筆紀錄。
- 第二次及併發報到不得建立第二筆紀錄。
- 活動兩天共用同一筆報到紀錄，不按日重置。

### 3.3 工作人員角色

- `staff`：查詢參加者、修改實際出席者、建立現場報名及執行報到。
- `admin`：具有 `staff` 的全部權限，另可發布場次異動及查閱異動歷程。
- 所有權限都必須在 API 端驗證。

### 3.4 場次事件

`session_events` 是持久化事件紀錄，也是 SSE 斷線補送依據。場次目前狀態仍以 `sessions` 及其關聯資料為準。事件 ID 必須可排序且持久化；事件 payload 至少包含受影響場次及異動前後必要資訊。

## 4. API 規劃

以下為第一版 REST API 草案。路徑可依實作微調，但角色權限及資料語意應保持一致。

### 4.1 公開議程

| Method | Endpoint | 說明 |
|---|---|---|
| GET | `/api/agenda` | 取得完整議程快照，包含最新事件游標 |
| GET | `/api/agenda/events` | SSE 即時異動串流；初次連線可使用 `after`，自動重連使用 `Last-Event-ID` |
| GET | `/api/sessions/:id` | 取得單一場次資料（若頁面需要） |

### 4.2 工作人員登入

| Method | Endpoint | 權限 | 說明 |
|---|---|---|---|
| POST | `/api/staff/login` | 公開 | 工作人員登入 |
| POST | `/api/staff/logout` | 已登入 | 登出 |
| GET | `/api/staff/me` | 已登入 | 取得目前登入者及角色 |

### 4.3 參加者查詢與報到

| Method | Endpoint | 權限 | 說明 |
|---|---|---|---|
| GET | `/api/staff/attendees?query=` | `staff`、`admin` | 依姓名或手機查詢，結果提供公司辨識 |
| GET | `/api/staff/tickets/:ticketCode` | `staff`、`admin` | 依票券識別碼查詢名額及報到狀態 |
| POST | `/api/staff/check-ins` | `staff`、`admin` | 執行報到；由資料庫唯一限制處理重複及併發 |
| POST | `/api/staff/attendees` | `staff`、`admin` | 建立現場報名名額及票券資料 |
| PATCH | `/api/staff/attendees/:id` | `staff`、`admin` | 更新實際出席者資料，並寫入更換紀錄 |

### 4.4 場次異動（僅 admin）

| Method | Endpoint | 權限 | 說明 |
|---|---|---|---|
| POST | `/api/staff/sessions/:id/changes` | `admin` | 發布場次異動；更新目前狀態並新增持久化事件 |
| GET | `/api/staff/session-events` | `admin` | 查閱已發布異動歷程 |

## 5. 報到 API 的競爭控制

不可採用「先查詢未報到，再由應用程式直接寫入」而沒有資料庫競爭控制的做法。

建議以單一 INSERT 搭配 `UNIQUE(attendee_id)`：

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

## 6. 安全與資料處理

- QR Code 不應直接包含姓名、手機等個資。
- 工作人員查詢、報到及資料修改 API 必須要求登入。
- 搜尋結果只回傳櫃台辨識所需欄位。
- 密碼需使用適當的單向雜湊，不可明文儲存。
- 場次異動發布權限必須由後端檢查，不能只依賴前端顯示控制。
- 匯入 Excel 時需驗證欄位、格式及重複資料，並回報匯入結果。
- 資料庫查詢使用 parameterized query，不可直接串接使用者輸入。
- 時間欄位使用明確時區策略；資料庫保存 `TIMESTAMPTZ`，活動畫面以台灣時間顯示。
