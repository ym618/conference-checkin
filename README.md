# Conference Check-in & Live Agenda

> 專案狀態：主要功能、後端整合測試及 CI 已完成；GitHub Actions CI #11 通過。系統已部署至 Render，並以既有 Neon PostgreSQL 作為資料庫；公開網站及 `/api/health` 已由使用者實際確認。Neon 中保留 40 場正式議程，另外 5 筆測試場次已清除。現場臨時報名及公開議程離線快取已加入開發分支；QR Code 掃描、弱網路、負載及效能驗收仍待完成。
> 專案目標：為兩天、約 2,000 人、4 個會議廳的研討會，提供參加者議程查詢、即時場次異動，以及工作人員報到管理功能。

## 1. 專案背景

客戶目前以 Google 表單收集報名資料，再匯出 Excel；活動現場由 8 個櫃台使用紙本名單報到。過去曾發生講者臨時換場，主要依靠廣播與白板通知，仍有參加者走錯廳或前往櫃台詢問。

本系統將報到資料、參加者議程及場次異動整合成一套網頁系統，優先處理現場流程的正確性、資訊即時性，以及網路不穩時的可用性。

## 2. 已確認需求

### 2.1 活動與資料

- 活動為期 2 天、4 個廳同時進行，約 40 場次、60 位講者、2,000 位參加者。
- 報名資料來源為 Google 表單匯出的 Excel；Excel 批次匯入流程目前尚未實作。
- 現場可能有臨時報名，過往約 80 人。
- 會場 Wi-Fi 在使用人數多時可能不穩定。

### 2.2 參加者與報到

- 參加者報到一次後，兩天皆有效；當日離場再入場及第二天入場，都只需出示識別證，不必重新報到。
- 同公司可以更換實際出席者；現場必須將資料改成實際到場者姓名，不接受他人代領，也不允許跨公司更換。
- 目前提供票券代碼查詢、票券 QR Code 下載及櫃台相機掃描；Excel 批次匯入尚未實作。
- 不要求參加者安裝 App。
- 參加者主要使用手機，可能在移動中單手查看議程。

### 2.3 場次異動

- 參加者開啟議程頁面時，異動應自動出現，不需手動重新整理。
- 離開頁面後再次開啟，必須取得最新資訊。
- 未開啟頁面時主動推播是加分項，不是必要條件。
- 異動類型包含換廳、時間調整、講者更換及場次取消；已取消場次可由 Admin 恢復。
- 只有 2–3 位大會工作人員可以發布異動；講者及各廳現場人員不能自行發布。
- 活動日期限制為 2026/12/28、2026/12/29；場次時間限制為以下八個時段：
  - 08:00–08:50
  - 09:00–09:50
  - 10:10–11:00
  - 11:10–12:00
  - 14:00–14:50
  - 15:00–15:50
  - 16:10–17:00
  - 17:10–18:00
- 議程每筆場次以有底色的標籤顯示開始日期及星期；日期篩選提供全部日期、活動第一天及活動第二天，預設為全部日期。
- 收到新增、修改、取消或恢復場次的即時事件時，以 Snackbar 顯示提示；載入失敗時顯示錯誤訊息及重試操作。

### 2.4 工作人員

- `staff` 櫃台人員負責查詢名單、修改實際出席者姓名、建立現場報名及執行報到，不可發布場次異動。現場報名需填寫公司名稱及參加者姓名，手機為選填；系統會沿用同名公司或建立新公司，並產生唯一票券代碼。建立後仍須由櫃台確認資料並執行報到。
- `admin` 大會異動管理人員可執行櫃台作業，並管理場次。
- 櫃台可能使用工作人員自己的手機或租用平板；異動發布人員主要使用手機。

## 3. 作業要求與驗收目標

1. 場次異動即時送到參加者端，並說明即時機制選擇。
2. 斷線後重新連線須補回漏掉的異動，畫面標示最後更新時間。
3. 8 個櫃台同時作業，同一張票被兩個櫃台同時掃描只能成功一次。
4. 工作人員一次報到流程目標在 3 秒內完成。
5. 參加者端手機優先、單手可操作；Chrome DevTools Slow 4G 下仍可開啟並查看議程。
6. 文件提供資料表設計、API 清單、測試計畫及本機執行方式。
7. 至少為場次異動及重複報到撰寫自動化測試。
8. 使用 GitHub 並保留有意義的 commit 紀錄。
9. 記錄需求探索、工程假設、刻意不做的範圍、AI 協作及實際投入時間。

以上是驗收目標；尚未完成測試的項目不代表已達成。

## 4. 角色與權限

| 角色 | 查詢參加者 | 建立／修改參加者資料 | 執行報到 | 發布／管理場次 |
|---|---:|---:|---:|---:|
| 參加者 | 公開議程 | 否 | 否 | 否 |
| `staff` 櫃台人員 | 是 | 是 | 是 | 否 |
| `admin` 大會異動管理人員 | 是 | 是 | 是 | 是 |

權限由伺服器端驗證；前端隱藏按鈕不能視為權限控管。登入狀態由 Backend session 驗證，管理 API 另依角色限制。

## 5. 技術架構

| 層次 | 採用技術 | 狀態 |
|---|---|---|
| Runtime | Node.js v26 | 已使用 |
| Backend | Express 5 | REST API、登入驗證、角色權限及 SSE 已實作 |
| Frontend | Vue 3、Vuetify 3、Vite | 議程、登入、參加者管理、Admin 場次管理介面已實作 |
| Database | Neon 託管 PostgreSQL | 已建立並成功連線 |
| Database driver | `pg` | 已使用 |
| Migration | 原生 SQL + Node.js migration runner | Migration 001–006 已建立；已執行的版本由資料庫紀錄 |
| API | REST | 參加者、報到、登入、議程及管理 API 已實作 |
| Realtime | Server-Sent Events（SSE） | 事件持久化、即時推送及斷線補送已實作並手動驗證 |
| Deployment | Render Web Service（Render Free） | 已部署並通過 health check；使用既有 Neon PostgreSQL |

### 5.1 主要技術決策

- 使用 Node.js + Express 5，避免在目前 Windows 開發環境額外架設 PHP 執行環境。
- 使用 Neon PostgreSQL，開發與 DEMO 預計共用同一個資料庫，不需在 Windows 本機安裝資料庫服務。
- 使用 `pg` 直接執行 SQL，不使用 ORM；Schema 變更以 migration 管理。
- 使用 Vue 3 + Vuetify 3 + Vite 建置前端。
- 使用 SSE 傳送伺服器端場次異動。異動先寫入 PostgreSQL，成功提交後再由 SSE polling 推送；以持久化事件 ID 支援斷線補送。
- 初版以單一 Node.js instance 為目標，不先引入 Redis 或其他訊息中介層。

詳細決策見 [`docs/technical-decisions.md`](docs/technical-decisions.md)。

## 6. 資料模型

完整欄位與約束以 [`docs/database-design.md`](docs/database-design.md) 為準。主要資料表如下：

| 資料表 | 用途 |
|---|---|
| `companies` | 公司資料 |
| `attendees` | 報名名額、票券及實際出席者資料 |
| `attendee_changes` | 同公司更換實際出席者的稽核紀錄 |
| `check_ins` | 一個名額／票券的一次性報到紀錄 |
| `staff_users` | 工作人員帳號及角色 |
| `rooms` | 會議廳 |
| `speakers` | 講者 |
| `sessions` | 場次目前狀態 |
| `session_speakers` | 場次與講者的多對多關聯 |
| `session_events` | 持久化場次異動事件及 SSE 補送依據 |
| `schema_migrations` | migration runner 的執行紀錄 |

報到狀態由 `check_ins` 的唯一約束保證；同一張票券不能建立第二筆報到。場次目前狀態以 `sessions` 及其關聯資料為準，`session_events` 保存異動歷程。

### 6.1 Migration 清單

| Migration | 用途 |
|---|---|
| `001_create_companies_and_staff_users.sql` | 建立公司及工作人員資料表 |
| `002_create_attendees_and_check_ins.sql` | 建立參加者、出席者異動及報到資料表 |
| `003_create_conference_schedule.sql` | 建立會議室、講者及議程相關資料表 |
| `004_create_session_events.sql` | 建立場次異動事件資料表 |
| `005_create_sessions.sql` | 建立 PostgreSQL session store 資料表 |
| `006_allow_session_restored_event.sql` | 將 `session.restored` 納入事件類型限制 |

Migration runner 透過 `schema_migrations` 記錄已套用版本；執行時會略過已記錄的 migration。Migration 006 已在目前開發資料庫執行，不應手動重複執行。

## 7. API 與流程文件

- 架構、資料模型與 API：[`docs/architecture-api-data.md`](docs/architecture-api-data.md)
- 資料庫欄位設計：[`docs/database-design.md`](docs/database-design.md)
- 使用流程與頁面規劃：[`docs/flow-page-plan.md`](docs/flow-page-plan.md)
- 客戶確認、工程假設與待釐清事項：[`assumptions.md`](assumptions.md)
- 自動化測試與驗收：[`docs/test-plan.md`](docs/test-plan.md)
- AI 協作紀錄：[`docs/ai-collaboration.md`](docs/ai-collaboration.md)
- 需求探索與客戶確認：[`docs/requirements-discovery.md`](docs/requirements-discovery.md)

## 8. 刻意不納入第一版的範圍

- 參加者原生 App。
- 必須安裝 App 才能接收的推播通知。
- 講者或各廳現場人員自行發布異動。
- 複雜的座位選擇、付款、票券轉售或退款流程。
- 未經需求支持的社交、聊天室或個人化推薦功能。
- 初版多 Node.js instance 的跨程序即時廣播；若部署需求改變再評估 PostgreSQL LISTEN/NOTIFY 或訊息中介層。
- Excel 批次匯入及寄送電子郵件功能目前不列為已完成實作；工作人員可在票券明細檢視並下載參加者 QR Code，櫃台可使用手機相機掃描票券 QR Code，再確認資料並執行報到。相關功能已加入開發分支，仍須完成瀏覽器及實機驗收。

## 9. 本機開發環境

### 9.1 環境需求

- Windows 10 1803 或可執行 Node.js v26 的環境。
- Node.js v26、npm、Git。
- Neon PostgreSQL connection string。
- 不需要在本機安裝 PostgreSQL、PHP、Docker、WSL 或 Redis。

### 9.2 設定環境變數

在 `backend/` 目錄下，複製 `.env.example` 為 `.env`，並填入 Neon 提供的連線字串：

```dotenv
DATABASE_URL=postgresql://...
PORT=3000
```

`.env` 不可提交 Git；只提交不含機密的 `.env.example`。

### 9.3 安裝與啟動 Backend

```bash
cd backend
npm install
npm run db:test
npm run db:migrate
npm run dev
```

- `npm run db:test`：測試 PostgreSQL 連線。
- `npm run db:migrate`：執行尚未套用的 SQL migration。
- `npm run dev`：使用 Node.js watch mode 啟動 Express。
- `npm start`：以一般模式啟動 Express。

Backend 預設使用 `http://localhost:3000`。

### 9.4 安裝與啟動 Frontend

另開終端機：

```bash
cd frontend
npm install
npm run dev
```

Vite 開發伺服器會將 `/api` 請求 proxy 至 `http://localhost:3000`。

### 9.5 目前已完成的手動驗證

**Backend 與資料庫**

- PostgreSQL 連線及 migration 執行。
- 參加者搜尋、票券查詢、更換實際出席者及異動歷程查詢。
- 報到成功、重複報到及報到狀態查詢。
- 議程查詢及日期、會議室篩選。
- 場次新增、修改、取消及 Admin 恢復。
- 場次日期／時段驗證：允許的活動日期與時段可正常建立；不允許日期或時段回傳 HTTP 400。
- 登入、登出、登入狀態查詢，以及 Admin／Staff 角色權限。
- Admin 可恢復已取消場次；非 Admin 回傳 HTTP 403、未登入回傳 HTTP 401、恢復非取消場次回傳 HTTP 409。
- SSE 即時推送及 Last-Event-ID 斷線補送；非法游標回傳 HTTP 400。
- SSE 收到 `session.created`、`session.updated`、`session.cancelled` 及 `session.restored` 事件。

**Frontend**

- 登入及依角色顯示管理功能。
- 參加者管理及報到操作介面。
- Admin 場次管理、新增／修改／取消及恢復場次介面。
- 議程日期／會議室篩選、SSE 即時更新及事件提示。
- Backend 中斷時顯示連線狀態，恢復後自動重新連線。
- Frontend production build 已成功。
- 公開議程顯示最後成功取得議程快照或套用 SSE 事件的時間；已部署後由使用者實際瀏覽器確認。

以上是已執行的手動驗證與建置檢查。自動化測試已新增，執行結果以 GitHub Actions 為準；目前仍未完成完整併發負載、壓力及弱網路測試。

## 10. 專案目錄

```text
conference-checkin/
├── backend/
│   ├── database/
│   │   └── migrations/
│   │       ├── 001_create_companies_and_staff_users.sql
│   │       ├── 002_create_attendees_and_check_ins.sql
│   │       ├── 003_create_conference_schedule.sql
│   │       ├── 004_create_session_events.sql
│   │       ├── 005_create_sessions.sql
│   │       └── 006_allow_session_restored_event.sql
│   ├── test/
│   │   └── api.integration.test.js
│   └── src/
│       ├── routes/
│       │   ├── attendees.js
│       │   ├── auth.js
│       │   ├── checkIns.js
│       │   ├── rooms.js
│       │   ├── sessions.js
│       │   └── speakers.js
│       ├── db.js
│       ├── migrate.js
│       ├── server.js
│       └── test-db.js
├── frontend/
│   └── src/
│       ├── services/
│       ├── stores/
│       ├── views/
│       │   ├── AdminSessionsView.vue
│       │   ├── AttendeesView.vue
│       │   ├── LoginView.vue
│       │   └── ScheduleView.vue
│       ├── App.vue
│       └── main.js
├── .github/
│   └── workflows/
│       └── ci.yml
├── docs/
│   ├── ai-collaboration.md
│   ├── requirements-discovery.md
│   ├── architecture-api-data.md
│   ├── database-design.md
│   ├── flow-page-plan.md
│   ├── technical-decisions.md
│   └── test-plan.md
├── assumptions.md
├── README.md
└── .gitignore
```

## 11. 尚待驗收的項目

- 8 個櫃台同時作業及報到流程 3 秒目標，尚未完成負載與實測。
- SSE 多 client、伺服器重啟後補送及長時間連線，仍需進一步驗證。
- 議程 snapshot 與 SSE eventCursor 已透過共用 advisory lock 實作銜接；競爭條件測試仍待補。
- Chrome DevTools Slow 4G、離線及恢復連線情境尚未完整驗收。開發分支已加入 Service Worker，快取公開議程及應用程式必要資源；離線快取仍須以實際瀏覽器驗證。
- 已新增 Node.js 內建測試框架的後端整合測試，涵蓋場次新增／修改事件持久化及同票券雙請求併發報到；GitHub Actions CI #11 已使用 PostgreSQL 16 執行並通過。
- Render 同源前後端服務已部署並可公開操作：`https://conference-checkin-iyfg.onrender.com`。Render Web Service 的 `DATABASE_URL` 指向既有 Neon PostgreSQL；`/api/health` 已確認正常。

## 12. 作業資訊（完成後補齊）

- 實際投入時間：約 20 小時 40 分鐘（依 GitHub commit 與開發討論紀錄估算，非精確計時）。
- 每日投入時間估算：
  | 日期 | 估算時間 |
  |---|---:|
  | 2026/12/26 | 約 2 小時 40 分鐘 |
  | 2026/12/27 | 約 5 小時 |
  | 2026/12/28 | 約 5 小時 |
  | 2026/12/29 | 約 4 小時 |
  | 2026/12/30 | 約 4 小時 |
  | **合計** | **約 20 小時 40 分鐘** |
- 可操作網址：`https://conference-checkin-iyfg.onrender.com`
- 部署平台：Render Web Service（Free plan），資料庫使用既有 Neon PostgreSQL
- GitHub Repository：`https://github.com/ym618/conference-checkin`

AI 使用及人工審查紀錄見 [`docs/ai-collaboration.md`](docs/ai-collaboration.md)。只記錄實際發生的使用情況，不預先填寫尚未發生的錯誤或成果。


## 13. Render 部署（單一來源）

本專案提供根目錄的 render.yaml，以單一 Render Web Service 同時提供 Express API 與 Vue 靜態檔案，讓前端使用同源的 /api 路徑及 session cookie。此設定已部署至目前的展示服務：`https://conference-checkin-iyfg.onrender.com`，並連接既有 Neon PostgreSQL。

1. 在 Render 建立 Blueprint，選擇本 Repository 及包含 render.yaml 的分支。
2. 建立或選擇 PostgreSQL 資料庫（目前程式使用 PostgreSQL；Render Web Service 的 DATABASE_URL 必須指向可連線的資料庫）。
3. 在 Web Service 環境變數設定 DATABASE_URL；SESSION_SECRET 由 Blueprint 產生，不要提交或公開。
4. 部署完成後，確認 https://<你的服務網址>/api/health 回傳 status: ok。
5. Blueprint 的 start command 會先執行 migration runner，再啟動 API；runner 會略過已套用的 migration。
6. 在可連線至同一 PostgreSQL 資料庫的環境建立管理員帳號：設定相同的 DATABASE_URL 後執行 npm run staff:create --prefix backend，依互動提示輸入帳號、密碼及角色。
7. 以實際服務網址測試公開議程、工作人員登入、場次管理及報到，再將網址填入第 12 節。

目前 Blueprint 使用 Render Free plan，適合短期展示及面試 DEMO；免費服務可能因閒置休眠，不應直接視為可承載正式 2,000 人活動的 production SLA。正式活動需另行評估常駐方案、資料庫容量、備援、連線數及負載。

## 14. 自動化測試

後端測試使用 Node.js 內建 node:test，不需新增測試框架相依套件。測試會在專用 PostgreSQL 資料庫執行 migration，建立獨立假資料，並於結束時清除測試資料。

本機執行前，請先建立專用、可丟棄的測試資料庫，設定 TEST_DATABASE_URL，再執行：

```bash
cd backend
TEST_DATABASE_URL="postgresql://..." npm test
```

不要將正式或共用開發資料庫當作測試資料庫。未設定 TEST_DATABASE_URL 時，整合測試會標示為 skipped；GitHub Actions 會啟動一次性的 PostgreSQL 16 服務並執行測試。
