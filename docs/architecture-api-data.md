# 架構、資料模型與 API 規劃

## 技術實作基礎

- Backend：Node.js v26 + Express 5
- Database：PostgreSQL（Neon）
- Database Driver：pg
- Realtime：SSE
- Frontend：Vue 3 + Vuetify 3

詳細技術決策請參考
[`technical-decisions.md`](technical-decisions.md)。

## 1. 架構概觀

```mermaid
flowchart LR
    P[參加者手機瀏覽器] -->|HTTPS: 讀取議程| API[應用程式 API]
    P <-->|SSE: 異動事件| API
    S[工作人員手機／平板] -->|HTTPS: 登入、查詢、報到、發布| API
    API --> DB[(關聯式資料庫)]
    X[Excel 匯入] --> API
    API --> DB
```

## 2. 即時機制選擇

### 初步選擇：SSE

場次異動主要是伺服器將更新送往參加者瀏覽器，資料流以單向推送為主；工作人員發布異動仍使用一般 HTTP API，因此 SSE 足以涵蓋主要需求。

建議流程：
1. 前端先取得完整議程快照及最新事件游標。
2. 前端建立 SSE 連線。
3. 後端推送新異動事件，事件帶有遞增 ID。
4. 瀏覽器重連時帶上最後收到的事件 ID。
5. 後端依游標補送之後的事件。
6. 若游標已超出保留範圍或無法確認連續性，前端重新取得完整議程快照。

### 風險與替代方案
- SSE 需要部署環境允許長連線，需確認反向代理的 buffering、timeout 與連線數設定。
- 若部署平台不適合 SSE，可改用短輪詢／長輪詢；輪詢仍須使用事件游標，不能只查「目前最新一筆」而漏掉中間異動。
- WebSocket 可行，但本作業的單向推送需求不一定需要雙向連線的複雜度。

## 3. 資料表草案

### attendees
| 欄位 | 說明 |
|---|---|
| id | 主鍵 |
| name | 實際出席者姓名 |
| company_name | 公司名稱 |
| phone | 手機 |
| created_at / updated_at | 建立／更新時間 |

### registrations
| 欄位 | 說明 |
|---|---|
| id | 主鍵 |
| attendee_id | 對應實際出席者 |
| ticket_code | 唯一且不可輕易猜測的票券識別碼 |
| registration_source | import / onsite |
| checked_in_at | 首次成功報到時間，未報到為 null |
| checked_in_by | 執行報到的工作人員 |
| created_at / updated_at | 建立／更新時間 |

約束：
- `ticket_code` 必須 UNIQUE。
- `checked_in_at` 只允許由未報到更新為已報到；重複請求不得建立第二次報到。
- 報到 API 需在交易中完成狀態檢查與更新，並處理競爭寫入。
- 若需要完整報到稽核歷程，可另建 `check_in_events`，但不應以多筆事件取代唯一的報到狀態。

### attendee_change_events（建議）
| 欄位 | 說明 |
|---|---|
| id | 主鍵 |
| registration_id | 被更換出席者的報名 |
| old_attendee_id | 原出席者 |
| new_attendee_id | 新出席者 |
| changed_by | 執行更換的工作人員 |
| created_at | 更換時間 |

用來保留同公司更換實際出席者的稽核歷程，避免只更新 `registrations.attendee_id` 後失去原始對應資訊。

### speakers
| 欄位 | 說明 |
|---|---|
| id | 主鍵 |
| name | 講者姓名 |
| bio | 簡介（可選） |

### sessions
| 欄位 | 說明 |
|---|---|
| id | 主鍵 |
| title | 場次標題 |
| description | 場次說明 |
| room | 會議廳 |
| starts_at / ends_at | 開始／結束時間 |
| status | scheduled / cancelled |
| updated_at | 更新時間 |

### session_speakers
- `session_id`
- `speaker_id`
- 複合主鍵 `(session_id, speaker_id)`。

### session_events
| 欄位 | 說明 |
|---|---|
| id | 遞增事件 ID／游標 |
| session_id | 影響的場次 |
| event_type | room_changed / time_changed / speaker_changed / cancelled |
| payload | 異動前後必要資料 |
| published_by | 發布者 |
| created_at | 發布時間 |

- `session_events` 是持久化事件紀錄，也是 SSE 補送依據。場次目前狀態仍以 `sessions` 及關聯資料為準。
- `id` 使用 PostgreSQL BIGINT，作為遞增事件游標。
- `payload` 使用 JSONB 儲存異動內容。
- 異動資料與事件紀錄應在同一個資料庫交易內完成。
- 事件成功寫入後才進行 SSE 推送。

### staff_users
| 欄位 | 說明 |
|---|---|
| id | 主鍵 |
| username | 登入帳號 |
| password_hash | 密碼雜湊 |
| role | checkin / organizer |
| active | 是否啟用 |

角色規則：
- `checkin`：報到、查詢、更換出席者、現場報名。
- `organizer`：上述功能，加上發布場次異動。
- 所有權限都必須在 API 端驗證。

## 4. API 草案

以下為 REST API 命名建議，實際路徑可依實作調整。

### 參加者議程
| Method | Endpoint | 說明 |
|---|---|---|
| GET | `/api/agenda` | 取得完整議程快照 |
| GET | `/api/agenda/events` | SSE 即時異動串流，支援事件游標 |
| GET | `/api/sessions/:id` | 取得單一場次資料 |

### 工作人員登入
| Method | Endpoint | 說明 |
|---|---|---|
| POST | `/api/staff/login` | 工作人員登入 |
| POST | `/api/staff/logout` | 登出 |
| GET | `/api/staff/me` | 取得目前登入者與角色 |

### 報到
| Method | Endpoint | 說明 |
|---|---|---|
| GET | `/api/staff/attendees?query=` | 依姓名／手機查詢，結果提供公司辨識 |
| GET | `/api/staff/tickets/:ticketCode` | 依票券識別碼查詢 |
| POST | `/api/staff/check-ins` | 執行報到；伺服器原子性防止重複 |
| POST | `/api/staff/attendees` | 建立現場參加者及報名資料 |
| PATCH | `/api/staff/registrations/:id/attendee` | 更新實際出席者資料 |

### 場次異動（僅 organizer）
| Method | Endpoint | 說明 |
|---|---|---|
| POST | `/api/staff/sessions/:id/changes` | 發布場次異動 |
| GET | `/api/staff/session-events` | 查閱異動歷程 |

## 5. 報到 API 的競爭控制

不可採用「先查詢未報到，再由應用程式直接寫入」而沒有資料庫競爭控制的做法。

建議以單一條件更新或交易搭配唯一約束，例如：

```sql
UPDATE registrations
SET checked_in_at = CURRENT_TIMESTAMP,
    checked_in_by = :staff_user_id
WHERE ticket_code = :ticket_code
  AND checked_in_at IS NULL;
```

- 受影響筆數為 1：本次報到成功。
- 受影響筆數為 0：再查詢票券是否存在及是否已報到，回傳「查無票券」或「已報到」。
- 若另有報到事件表，需在同一交易中寫入，避免狀態與事件不一致。

PostgreSQL 使用條件式 UPDATE：

- 只有 `checked_in_at IS NULL` 的資料可以被更新。
- 透過 UPDATE 影響筆數判斷是否成功。
- 兩個請求同時操作同一筆資料時，由資料庫負責序列化競爭寫入。

## 6. 資料與安全注意事項

- QR Code 不應直接包含姓名、手機等個資。
- 工作人員查詢 API 必須要求登入。
- 搜尋結果只回傳櫃台辨識所需欄位。
- 密碼需使用適當的單向雜湊，不可明文儲存。
- 場次異動發布權限必須由後端檢查。
- 匯入 Excel 時需驗證欄位、格式及重複資料，並回報匯入結果。
- 所有時間統一採明確時區策略；活動顯示使用台灣時間。
