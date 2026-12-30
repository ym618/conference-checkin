# 架構、資料模型與 API

本文件摘要說明目前實作。資料表欄位及約束詳見 [database-design.md](database-design.md)。

## 1. 架構

- **Frontend：** Vue 3、Vuetify 3、Vite。
- **Backend：** Node.js 26、Express 5。
- **Database：** Neon PostgreSQL，使用 pg。
- **Authentication：** express-session 與 PostgreSQL session store。
- **Realtime：** SSE，事件由 PostgreSQL 持久化。
- **Deployment：** Render 單一 Web Service，前後端同源。

目前以單一 Node.js instance 為部署目標。Render Free 可能閒置休眠，適合 DEMO，不代表正式活動 SLA。

## 2. 主要資料表

| 資料表 | 用途 |
|---|---|
| companies | 公司主檔 |
| attendees | 一個報名名額、票券及實際出席者 |
| attendee_changes | 實際出席者姓名更換歷程 |
| check_ins | 一次性報到紀錄；attendee_id UNIQUE |
| staff_users | 工作人員帳號及角色 |
| rooms、speakers | 會議室及講者 |
| sessions、session_speakers | 場次及講者關聯 |
| session_events | 持久化場次異動及 SSE 補送游標 |
| schema_migrations | Migration 執行紀錄 |

Migration 001–006 已建立。詳細欄位、外鍵及索引以 database-design.md 為準。

## 3. 即時議程 SSE

1. GET /api/sessions 在同一 transaction 取得議程 snapshot 及 eventCursor。
2. 前端以 GET /api/sessions/events?after=eventCursor 建立 SSE 連線。
3. 場次新增、修改、取消及恢復在同一 transaction 更新資料並寫入 session_events。
4. 後端 polling PostgreSQL，將已提交事件送給連線中的瀏覽器。
5. 斷線重連依 Last-Event-ID 補送；heartbeat 每 15 秒傳送。
6. 場次發布及議程快照共用 advisory lock，避免 snapshot 與 cursor 之間漏事件。

目前已手動驗證場次事件推送、heartbeat 及單筆斷線補送。多筆連續補送、Backend 重啟及 snapshot/cursor 競爭條件仍待測。

## 4. 報到與即時同步

- POST /api/check-ins 由已登入的 Staff／Admin 執行。
- check_ins.attendee_id 的 UNIQUE constraint 保證同一票券只能成功一次。
- 報到交易使用 advisory lock，避免事件 ID 順序與 transaction commit 順序不一致。
- GET /api/check-ins/events 提供登入後的報到 SSE。
- 其他工作人員收到事件時，只更新目前已載入名單中相同票券的 checked_in_at；若明細正開啟同一張票券，也同步更新明細，不重新載入整份名單。
- 報到 SSE 事件包含事件 ID、ticketCode 及 checkedInAt。

## 5. API 清單

### 認證
| Method | Endpoint | 權限 | 用途 |
|---|---|---|---|
| POST | /api/auth/login | 公開 | 登入 |
| POST | /api/auth/logout | 已登入 | 登出 |
| GET | /api/auth/me | 已登入 | 取得目前使用者 |

### 參加者及報到
| Method | Endpoint | 權限 | 用途 |
|---|---|---|---|
| GET | /api/attendees | Staff／Admin | 搜尋參加者 |
| GET | /api/attendees/:ticketCode | Staff／Admin | 查詢票券 |
| PATCH | /api/attendees/:ticketCode/name | Staff／Admin | 修改實際出席者姓名 |
| GET | /api/attendees/:ticketCode/changes | Staff／Admin | 查詢姓名異動歷程 |
| POST | /api/attendees/on-site | Staff／Admin | 建立現場報名 |
| POST | /api/check-ins | Staff／Admin | 執行報到 |
| GET | /api/check-ins/events | Staff／Admin | 報到 SSE |

### 議程及管理
| Method | Endpoint | 權限 | 用途 |
|---|---|---|---|
| GET | /api/sessions | 公開 | 取得議程及 eventCursor |
| GET | /api/sessions/events | 公開 | 場次異動 SSE |
| GET | /api/rooms | Admin | 取得會議室 |
| GET | /api/speakers | Admin | 取得講者 |
| POST | /api/sessions | Admin | 新增場次 |
| PATCH | /api/sessions/:id | Admin | 修改場次 |
| POST | /api/sessions/:id/cancel | Admin | 取消場次 |
| POST | /api/sessions/:id/restore | Admin | 恢復場次 |
| GET | /api/health | 公開 | 健康檢查 |

## 6. 離線快取

Service Worker 快取公開議程 API 最近一次成功回應，以及必要的前端 HTML、JavaScript、CSS 等資源。離線時可查看快取資料，但不包含斷線期間的新異動。登入、參加者查詢、現場報名、報到及管理 API 不做離線支援。

Excel 批次匯入、Email 寄送 QR Code 及 Web Push 不在本次範圍。
