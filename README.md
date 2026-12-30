# Conference Check-in & Live Agenda

研討會報到與即時議程系統，支援參加者查詢議程、工作人員報到，以及 Admin 發布場次異動。

**Demo：** https://conference-checkin-iyfg.onrender.com  
**Repository：** https://github.com/ym618/conference-checkin

## 功能

### 公開議程
- 依日期、時段及會議室篩選場次。
- Admin 新增、修改、取消及恢復場次後，以 SSE 即時更新已開啟的議程。
- 斷線後依事件游標補送異動。
- Service Worker 快取公開議程及必要前端資源；離線時可檢視最後成功載入的議程，並提示資料可能過期。

### 工作人員
- Admin／Staff 登入及角色權限控管。
- 依票券代碼、姓名或手機查詢參加者。
- 修改實際出席者姓名並保留異動紀錄。
- 建立現場報名，產生唯一票券代碼。
- 顯示及下載票券 QR Code；掃描後開啟票券明細，由工作人員確認後報到。
- 報到成功後以 SSE 更新其他工作人員目前已載入頁面中的報到狀態，不重新載入整份名單。
- 資料庫唯一限制及交易確保同一票券只能報到一次。

## 技術架構

| 層次 | 技術 |
|---|---|
| Frontend | Vue 3、Vuetify 3、Vite |
| Backend | Node.js 26、Express 5 |
| Database | Neon PostgreSQL、pg |
| Authentication | express-session、PostgreSQL session store |
| Realtime | Server-Sent Events（SSE） |
| Deployment | Render Web Service |

前後端由同一個 Render Web Service 提供，使用同源 API 與 session cookie。SSE 事件寫入 PostgreSQL，支援重連補送；目前部署設計以單一 Node.js instance 為範圍。

## 本機啟動

需求：Node.js 26、npm、Git，以及可連線的 PostgreSQL。

1. 在 backend/.env 設定 DATABASE_URL、SESSION_SECRET。
2. 安裝並啟動 Backend：

~~~bash
cd backend
npm install
npm run db:migrate
npm run dev
~~~

3. 另開終端機啟動 Frontend：

~~~bash
cd frontend
npm install
npm run dev
~~~

Vite 開發伺服器會將 /api 請求轉送至 http://localhost:3000。

## 自動化測試

測試使用 Node.js 內建 node:test 與專用 PostgreSQL 資料庫。請勿使用正式或共用資料庫。

~~~bash
cd backend
TEST_DATABASE_URL="postgresql://..." npm test
~~~

未設定 TEST_DATABASE_URL 時，整合測試會略過。GitHub Actions 會啟動一次性 PostgreSQL 16，執行後端整合測試及前端 production build。

## 實際投入時間

依開發紀錄估算，時間以約 10 分鐘為單位：

| 日期 | 投入時間 |
|---|---:|
| 2026-12-26 | 約 2 小時 40 分 |
| 2026-12-27 | 約 5 小時 |
| 2026-12-28 | 約 5 小時 |
| 2026-12-29 | 約 4 小時 |
| 2026-12-30 | 約 6 小時 |
| **合計** | **約 22 小時 40 分** |

以上為開發紀錄回推的估算值，非系統精確計時。

## 文件

| 文件 | 內容 |
|---|---|
| [需求探索](docs/requirements-discovery.md) | 背景、客戶確認及需求範圍 |
| [工程假設](assumptions.md) | 設計假設、限制及不做項目 |
| [架構與 API](docs/architecture-api-data.md) | 系統架構、API 與事件流程 |
| [資料庫設計](docs/database-design.md) | 資料表、欄位及約束 |
| [頁面流程](docs/flow-page-plan.md) | 角色操作與頁面規劃 |
| [技術決策](docs/technical-decisions.md) | 技術選型及限制 |
| [測試計畫](docs/test-plan.md) | 自動化與人工驗收 |
| [AI 協作紀錄](docs/ai-collaboration.md) | AI 使用及人工審查 |

## 已知限制與範圍

- Excel 批次匯入、Email 寄送 QR Code、Web Push 不在本次交付範圍。
- 離線模式只支援檢視先前快取的公開議程；登入、查詢、報名、報到及管理操作仍需網路。
- Render Free 可能因閒置休眠，適合展示及 DEMO，不代表正式活動 SLA。
- 目前以單一 Node.js instance 為部署目標；多 instance 即時廣播尚未支援。
- 2,000 人是活動總參加人數，不代表同時報到連線數。報到情境以最多 8 個櫃台同時操作為測試基準。

## 驗收狀態

- 已部署 Render，公開議程、登入及報到流程已由使用者實際驗證。
- iPhone Chrome QR Code 掃描已由使用者確認可用。
- 跨工作人員報到即時同步已在正式環境驗證。
- GitHub Actions CI #107 已通過離線登入初始化修正及前端 production build；CI #98 已通過同票券併發、8 張不同票券並行及報到 SSE 補送測試。使用者已確認 SSE 斷線重連、Slow 4G 載入，以及完全離線後重新整理仍可顯示快取議程。8 櫃台現場操作未進行人工驗收，併發情境由 CI 自動化測試涵蓋。詳見 [測試計畫](docs/test-plan.md)。
