# Live 工作台重新發佈步驟（2026-12-19 Q3=A）

> 裁決：Q3=A — 我產出逐步指令，你在發佈平台本人操作。
> **現況先診斷（2026-12-19 實測）**：allowlist 與中繼已不需要你在平台設環境變數——
>  請見下方「已完成的準備」，那些是第五輪就改好的。你只需做「重新發佈」這一步。

## 一、已完成的準備（不用你做，也不要重複設）

| 項目 | 狀態 | 位置 |
|---|---|---|
| 跨域 allowlist | ✅ 已含 Pages origin | `web/telemetry-allowlist.txt` 最後一行 `https://chun-chieh-chang.github.io` |
| allowlist 後備來源 | ✅ 已改為版控檔（因平台只注入 PORT、無法設任意 env） | `web/telemetry-origin.js`、`web/server.js` |
| 中繼目標 | ✅ 已填入 live 網址 | `web/index.html` 的 `meta[name="telemetry-relay"]` |
| 導流橫幅 | ✅ 已上線（Pages 訪客看得到入口） | `web/app.js` 的 `setupStaticSiteBanner()` |
| OPTIONS preflight | ✅ 已處理 | `web/server.js` 的 `/api/telemetry` |

⚠️ **不要再去找 `TELEMETRY_ALLOWED_ORIGINS` 環境變數的設定入口**——2026-10-15 第七輪已實測
「平台只注入 PORT、沒有任意 env 介面」，所以才改成版控檔。env 有值時仍優先，但不必設。

## 二、你要做的（唯一外部動作）：重新發佈 live 實例

1. 到你的 WorkBuddy /sites 發佈平台，找到既有的 live 工作台實例
   （目前中繼 meta 指向 `https://653536468db14d6c83b3457c6f855340.sg.agentos-app.run`，
   但 **公開網址每次重新發佈都會換**，以平台顯示的新網址為準）。
2. 用**目前 main 分支的最新程式碼**重新發佈一次（讓上面那些已改好的允許清單與中繼設定生效）。
   - 若平台是從 repo 建置：確認它跑 `npm run build`（`prestart` 會自動做）並由 `npm start` 啟動。
   - 若平台只上傳原始碼：`prestart` 會在實例就地重建 dist/，不需你手動上傳 dist/。
3. 發佈完成後，把**新的公開網址**記下來（舊網址會失效）。這個網址要回填到兩個地方：
   - `web/index.html` 的 `meta[name="telemetry-relay"]`（Pages 中繼目標）
   - `web/app.js` 的 `setupStaticSiteBanner()` 裡的導流 links（若有寫死）
   → 這兩處我可以幫你改，你把新網址貼回對話即可。

## 三、驗證（我可以在你回覆後代跑，或你自己跑）

```bash
# 1. 新 live 的首頁要 200
curl -s -o /dev/null -w "%{http_code}\n" <新的-live-網址>/

# 2. allowlist 來源的 preflight 要 204 且帶 ACAO
curl -s -i -X OPTIONS <新的-live-網址>/api/telemetry \
  -H 'Origin: https://chun-chieh-chang.github.io' \
  -H 'Access-Control-Request-Method: POST' | grep -i 'HTTP/\|access-control-allow-origin'

# 3. 陌生來源要 403（確認把關沒被放寬）
curl -s -o /dev/null -w "%{http_code}\n" -X OPTIONS <新的-live-網址>/api/telemetry \
  -H 'Origin: https://evil.example.com' -H 'Access-Control-Request-Method: POST'

# 4. 觀察 2–4 週後，語料是否開始累積
curl -s "<新的-live-網址>/api/telemetry/export?token=<token>" | head -c 400
```

通過條件：① 200；② 204 + ACAO 為 Pages origin；③ 403；④ count 從 2 開始成長。

## 四、若要改回 env 路線（不建議，僅供對照）

只有在你能控制平台 env 時才需要：
`TELEMETRY_ALLOWED_ORIGINS=https://chun-chieh-chang.github.io`。
但目前平台沒有這個介面，因此**以版控檔為準**。

---

> 附註：F3「補排行榜點擊事件」會放大語料量但稀釋「真人查詢」純度，
> 依裁決頁 Q3 的訊息，等語料開始累積、觀察 2–4 週後再評估，本次不做。
