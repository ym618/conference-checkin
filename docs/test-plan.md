# 自動化測試與驗收計畫

本文件區分自動化測試與人工驗收。只有實際執行通過的項目才標示為已通過。

## 1. 自動化測試

執行方式：

~~~bash
cd backend
TEST_DATABASE_URL="postgresql://..." npm test
~~~

必須使用專用、可丟棄的 PostgreSQL 測試資料庫，不可指向正式 Neon 資料庫。未設定 TEST_DATABASE_URL 時，測試會略過；GitHub Actions 會啟動 PostgreSQL 16 執行測試。

| 案例 | 驗證內容 | 狀態 |
|---|---|---|
| EVT-01 | Admin 建立場次，資料及 session.created 事件一併保存 | CI 通過 |
| EVT-02 | Admin 修改場次，資料及 session.updated 事件正確保存 | CI 通過 |
| CHK-01 | 同一票券同時送出兩個報到請求，只建立一筆紀錄 | CI 通過 |
| CHK-02 | 8 張不同票券同時報到，8 個請求均成功 | 新增測試，待 CI |
| SSE-01 | 使用舊 Last-Event-ID 重新連線，可補送已提交的報到事件 | 新增測試，待 CI |
| ATT-01 | 現場報名沿用既有公司、建立唯一票券，且不自動報到 | CI 通過 |

CI 同時執行前端 production build。測試資料使用隨機識別碼，結束後清除。

## 2. 人工驗收

### 報到流程
- [x] 現場報名建立成功，建立後不自動報到。
- [x] QR Code 可顯示及下載。
- [x] iPhone Chrome 可掃描 QR Code，掃描後只開啟票券明細。
- [x] 報到成功後，其他工作人員目前頁面中相同票券的狀態標籤即時更新，不重載名單。
- [x] 重複報到不會新增第二筆紀錄。
- [ ] 8 個櫃台分別處理不同票券的現場操作與耗時量測。

### 議程即時更新
- [x] 場次新增、修改、取消及恢復可透過 SSE 更新已開啟的議程。
- [x] 已驗證 SSE heartbeat 及單筆斷線補送。
- [ ] 多筆事件連續補送及事件順序。
- [ ] Backend 重啟後，已提交事件仍可補送。
- [ ] 議程快照與 SSE eventCursor 競爭條件測試。

### 離線及弱網路
- [ ] 首次正常連線載入議程後，斷網並重新整理，確認仍顯示快取議程。
- [ ] 離線時確認畫面顯示快取／非最新提示。
- [ ] 離線時確認登入、報到及管理 API 不會被誤認為成功。
- [ ] 恢復網路後確認議程重新取得最新資料，SSE 重新連線。
- [ ] Chrome DevTools Slow 4G 下測試初次載入、日期篩選及場次異動。

## 3. 測試操作方式

### 離線快取
1. 使用 Chrome 開啟公開議程，等待 Service Worker 安裝完成（DevTools → Application → Service Workers 可確認）。安裝時會預先快取公開議程。
2. 開啟 DevTools → Network，勾選 Offline；不要勾選 Disable cache。
3. 重新整理頁面。
4. 確認仍可看到先前載入的議程，並出現離線／快取提示。
5. 在 Network 取消 Offline，確認議程重新同步。

注意：離線資料是上次成功載入的快照，不包含斷網期間的新異動。登入、參加者查詢、現場報名、報到及 Admin 管理功能需要網路。

### Slow 4G
1. 開啟 Chrome DevTools → Application → Storage，清除網站資料並取消註冊 Service Worker，以測試首次載入。
2. 開啟 Network，Throttling 選擇 Slow 4G，勾選 Disable cache。
3. 重新載入公開議程，量測首次載入。
4. 記錄主要內容出現時間，確認日期、時段及會議室篩選可操作。
5. 觸發一筆場次異動，確認 SSE 恢復連線後畫面更新。

### 最多 8 個櫃台
以 8 個不同票券同時報到為主，不以 2,000 人同時報到作為假設。另以兩個櫃台同時處理同一張票券，確認只有一筆報到成功。

## 4. 已知限制

- Excel 批次匯入、Email QR Code 及 Web Push 不在本次範圍。
- 目前已通過的同票券併發測試證明資料庫唯一性；8 張不同票券同時報到的新增測試仍需 CI 結果確認。
- 3 秒是單次報到流程目標，尚無正式量測數據。
- Render Free 適合 DEMO，不提供正式活動 SLA。
