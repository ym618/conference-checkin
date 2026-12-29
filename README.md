# Conference Check-in & Live Agenda

> 專案狀態：Backend 基礎 API、參加者報到、場次異動發布及 SSE 即時更新與斷線補送已完成初步實作及手動驗證；Frontend 議程查詢與 SSE 即時更新畫面已實作，工作人員業務介面、登入驗證、自動化測試及部署仍待完成。
> 專案目標：為兩天、約 2,000 人、4 個會議廳的研討會，提供參加者議程查詢、即時場次異動，以及工作人員報到管理功能。

## 1. 專案背景

客戶目前以 Google 表單收集報名資料，再匯出 Excel；活動現場由 8 個櫃台使用紙本名單報到。過去曾發生講者臨時換場，主要依靠廣播與白板通知，仍有參加者走錯廳或前往櫃台詢問。

本系統將報到資料、參加者議程及場次異動整合成一套網頁系統，優先處理現場流程的正確性、資訊即時性，以及網路不穩時的可用性。

## 2. 已確認需求

### 2.1 活動與資料

- 活動為期 2 天、4 個廳同時進行，約 40 場次、60 位講者、2,000 位參加者。
- 報名資料來源為 Google 表單匯出的 Excel。
- 現場可能有臨時報名，過往約 80 人。
- 會場 Wi-Fi 在使用人數多時可能不穩定。

### 2.2 參加者與報到

- 參加者報到一次後，兩天皆有效；當日離場再入場及第二天入場，都只需出示識別證，不必重新報到。
- 同公司可以更換實際出席者；現場必須將資料改成實際到場者姓名，不接受他人代領，也不允許跨公司更換。
- 預計提供 QR Code，亦須保留姓名或手機查詢方式；同名同姓時以公司協助辨識。
- 不要求參加者安裝 App。
- 參加者主要使用手機，可能在移動中單手查看議程。

### 2.3 場次異動

- 參加者開啟議程頁面時，異動應自動出現，不需手動重新整理。
- 離開頁面後再次開啟，必須取得最新資訊。
- 未開啟頁面時主動推播是加分項，不是必要條件。
- 異動類型包含換廳、時間調整、講者更換及場次取消。
- 只有 2–3 位大會工作人員可以發布異動；講者及各廳現場人員不能自行發布。
- 議程每筆場次均以有底色的標籤顯示開始日期及星期；活動第一天與第二天使用不同顏色。日期篩選提供「全部日期」、「活動第一天」及「活動第二天」，預設為全部日期。講者資訊靠左、會議室靠右排列；未指定講者或會議室時，不顯示對應欄位。
- 收到新增、修改或取消場次的即時事件時，以 Snackbar 顯示短暫提示；載入失敗時也顯示錯誤提示，並保留畫面上的錯誤訊息及重試操作。

### 2.4 工作人員

- 櫃台人員負責查詢名單、修改實際出席者姓名、處理現場報名及執行報到，不可發布場次異動。
- 2–3 位異動發布人員同時具有報到支援權限。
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

| 角色 | 查詢參加者 | 建立／修改參加者資料 | 執行報到 | 發布場次異動 |
|---|---:|---:|---:|---:|
| 參加者 | 公開議程 | 否 | 否 | 否 |
| `staff` 櫃台人員 | 是 | 是 | 是 | 否 |
| `admin` 大會異動管理人員 | 是 | 是 | 是 | 是 |

權限必須由伺服器端驗證；前端隱藏按鈕不能視為權限控管。

## 5. 技術架構

| 層次 | 採用技術 | 狀態 |
|---|---|---|
| Runtime | Node.js v26 | 已使用 |
| Backend | Express 5 | 已實作 |
| Frontend | Vue 3、Vuetify 3、Vite | 議程查詢、日期／會議室篩選及 SSE 即時更新畫面已實作；工作人員介面尚待實作 |
| Database | Neon 託管 PostgreSQL | 已建立並成功連線 |
| Database driver | `pg` | 已使用 |
| Migration | 原生 SQL + Node.js migration runner | 004 份 migration 已執行及驗證 |
| API | REST | 參加者、報到及場次 API 已實作並手動驗證 |
| Realtime | Server-Sent Events（SSE） | 已實作即時推送及斷線補送，手動測試通過 |
| Deployment | Render（候選） | 尚未定案及驗證 |

### 5.1 主要技術決策

- 使用 Node.js + Express 5，避免在目前 Windows 開發環境額外架設 PHP 執行環境。
- 使用 Neon PostgreSQL，開發與 DEMO 預計共用同一個資料庫，不需在 Windows 本機安裝資料庫服務。
- 使用 `pg` 直接執行 SQL，不使用 ORM；Schema 變更以 migration 管理。
- 使用 Vue 3 + Vuetify 3 + Vite 建置前端。
- 使用 SSE 傳送伺服器端場次異動。異動先寫入 PostgreSQL，成功提交後再推送；以持久化事件 ID 支援斷線補送。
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

報到狀態由 `check_ins` 的唯一外鍵約束保證；同一張票券不能建立第二筆報到。場次目前狀態以 `sessions` 及其關聯資料為準，`session_events` 保存異動歷程。

### 6.1 目前資料庫實作進度

已建立並執行以下 migration：

| Migration | 建立資料表 | 狀態 |
|---|---|---|
| `001_create_companies_and_staff_users.sql` | `companies`、`staff_users` | 已執行及驗證 |
| `002_create_attendees_and_check_ins.sql` | `attendees`、`attendee_changes`、`check_ins` | 已執行及驗證 |
| `003_create_conference_schedule.sql` | `rooms`、`speakers`、`sessions`、`session_speakers` | 已執行及驗證 |
| `004_create_session_events.sql` | `session_events` | 已執行及驗證 |

另外建立 `schema_migrations`，記錄已執行的 migration。

Migration runner 已驗證首次執行成功，重複執行會略過已套用的版本。

## 7. API 與流程文件

- 架構、資料模型與 API：[`docs/architecture-api-data.md`](docs/architecture-api-data.md)
- 資料庫欄位設計：[`docs/database-design.md`](docs/database-design.md)
- 使用流程與頁面規劃：[`docs/flow-page-plan.md`](docs/flow-page-plan.md)
- 客戶確認、工程假設與待釐清事項：[`assumptions.md`](assumptions.md)
- 自動化測試與驗收：[`docs/test-plan.md`](docs/test-plan.md)
- AI 協作紀錄：[`docs/ai-collaboration.md`](docs/ai-collaboration.md)

## 8. 刻意不納入第一版的範圍

- 參加者原生 App。
- 必須安裝 App 才能接收的推播通知。
- 講者或各廳現場人員自行發布異動。
- 複雜的座位選擇、付款、票券轉售或退款流程。
- 未經需求支持的社交、聊天室或個人化推薦功能。
- 初版多 Node.js instance 的跨程序即時廣播；若部署需求改變再評估 PostgreSQL LISTEN/NOTIFY 或訊息中介層。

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

Vite 開發伺服器會將 `/api` 請求 proxy 至 `http://localhost:3000`。以前端顯示 API health check 成功，可確認前後端基本連線。

### 9.5 目前可執行的驗證

Backend：

```bash
cd backend
npm run db:test
npm run db:migrate
npm run dev
```

目前已完成並手動驗證：
- PostgreSQL 連線及 migration 執行。
- 參加者搜尋、票券查詢及更換實際出席者。
- 更換出席者歷程查詢。
- 報到成功、重複報到及報到狀態查詢。
- 議程查詢及日期、會議室篩選。
- 新增、修改及取消場次。
- admin 與 staff 的場次異動權限區分。
- SSE 即時推送 session.created、session.updated、session.cancelled。
- SSE 使用 Last-Event-ID 進行斷線補送及非法游標驗證。
以上為目前已執行的手動驗證，不代表已具備自動化測試或完整併發測試。

前端議程畫面已完成本機手動驗證：
- 每筆場次以不同底色標籤顯示開始日期及星期；日期篩選提供全部日期、活動第一天及活動第二天，預設顯示全部日期。講者與會議室排列於同一行兩端。
- 收到場次新增、修改及取消事件時即時更新畫面，並以 Snackbar 顯示提示。
- Backend 中斷時顯示重新連線狀態；Backend 恢復後，SSE 自動重新連線並恢復即時更新。
- 載入失敗時顯示錯誤訊息，並提供重試操作。

## 10. 專案目錄

```text
conference-checkin/
├── backend/
│   ├── database/
│   │   └── migrations/
│   │       ├── 001_create_companies_and_staff_users.sql
│   │       ├── 002_create_attendees_and_check_ins.sql
│   │       ├── 003_create_conference_schedule.sql
│   │       └── 004_create_session_events.sql
│   ├── src/
│   │   ├── routes/
│   │   │   ├── attendees.js
│   │   │   └── checkIns.js
│   │   ├── db.js
│   │   ├── migrate.js
│   │   ├── server.js
│   │   └── test-db.js
│   ├── .env                  # 本機機密，不提交 Git
│   ├── .env.example
│   ├── package.json
│   └── package-lock.json
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── App.vue
│   │   ├── main.js
│   │   └── style.css
│   ├── vite.config.js
│   ├── package.json
│   └── package-lock.json
├── docs/
│   ├── ai-collaboration.md
│   ├── architecture-api-data.md
│   ├── database-design.md
│   ├── flow-page-plan.md
│   ├── technical-decisions.md
│   └── test-plan.md
├── assumptions.md
├── README.md
└── .gitignore
```

## 11. 驗收重點

- 同一張識別證由兩個櫃台同時報到時，只有一筆成功。
- 重複報到會得到明確結果，不會重複建立紀錄。
- 非 `admin` 呼叫場次異動發布 API 時，伺服器拒絕操作。
- 參加者開啟議程期間，場次異動能自動反映。
- 網路中斷後重新連線，能補回中斷期間的異動；若事件游標失效，能重新取得完整最新議程。
- Slow 4G 下仍能載入議程主要內容，並辨識資料是否為最新。
- 報到流程以自動化測試及實際操作量測，確認是否符合 3 秒目標。

## 12. 作業資訊（完成後補齊）

- 實際投入時間：`[完成後填寫]`
- 可操作網址：`[部署後填寫]`
- GitHub Repository：`[填入 Repo URL]`
- 部署平台：`[確認後填寫]`

AI 使用及人工審查紀錄見 [`docs/ai-collaboration.md`](docs/ai-collaboration.md)。只記錄實際發生的使用情況，不預先填寫尚未發生的錯誤或成果。
