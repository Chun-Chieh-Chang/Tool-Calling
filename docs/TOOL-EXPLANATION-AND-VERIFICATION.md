# 工具解說與雙軌驗證 — 系統定位修訂（2026-12-19）

> 本文記錄一次「應用定位」修訂：從「工具搜尋庫」升級為「工具箱＋Agent 協作調度系統」。
> 資料來源仍是 `registry/tools.json`（SSOT）；本文只描述機制，不重複工具清單。

## 一、緣起：與工具盤點影片的落差

使用者引用一支「每週 GitHub 熱門開源專案盤點」影片，指出本專案工具「也能如此清楚地
解釋每一個工具的詳細功能與用法」。該類影片「清楚」的關鍵不是欄位多，而是每個工具都講成
一段有結構的話：**是什麼、解決什麼痛點、怎麼用、何時不要用**。

對照本專案現況（修訂前）：
- `cli.js info` / MCP `get_tool_detail` 回傳**原始 JSON 欄位**，欄位齊全但不成解說。
- Web 工具卡只顯示一句描述＋useCase／negativeConstraints 標籤，點開沒有完整解說。
- `plan` 只輸出開發工具鏈，**沒有對應的驗證方式**——做完一步不知道怎麼證明做對了。

## 二、兩項核心能力

### 2.1 影片式四面向解說（`core/explain.js`）

純函式、零 I/O、零 import，CLI／MCP／Web 三端共用。輸出固定四面向：

| 面向 | 內容 | 資料來源 |
|---|---|---|
| 定位與痛點 | 是什麼、解決什麼 | `description_zh`／`useCase_zh`（回退原文） |
| 安裝與用法 | 安裝指令、系統調用、能力與觸發詞 | `install`／`capabilities`／`triggers` |
| 適用與限制 | 優勢、禁用場景、授權與維護 | `advantages`／`negativeConstraints`／`repoMeta`（經 `summarizeRepo`，無資料時為 null） |
| 競品比較 | 同分類、按星數排序（最多三筆） | 傳入的完整工具庫 |

三個入口：
- CLI：`node cli.js explain <id>`
- MCP：`explain_tool`
- Web：工具卡右上角「解說」按鈕 → `<dialog>` 對話框

**顯示層守則**：優先繁體譯文（`*_zh`），但不覆寫原文欄位——原文同時是檢索索引與
rerank 提示內容（見 `core/registry.js` 的 `displayText` 註解）。`registry` 中
`advantages_zh` 同時存在「字串」與「陣列」兩種形態，解說層不被原文形態綁住。

**不編造**：registry 沒有工具層級的 Input/Output 契約欄位，解說層就不假裝有；
改以 `capabilities` 如實描述，詳細 I/O 契約由 `plan` 的步驟提供。

### 2.2 開發＋驗證雙軌（`core/verification.js`）

`planToolSet` 原本只輸出開發工具鏈。本模組為每一步**新增** `verify` 欄位：

| 欄位 | 內容 |
|---|---|
| `method` | 用哪個工具、看什麼產出（工具名＋宣告的輸出格式） |
| `check` | 輸出如何回驗輸入的銜接 |
| `passCriteria` | 何謂做對（取自工具的 `useCase`） |
| `negativeCheck` | 確認沒踩到 `negativeConstraints` 的禁用場景 |

**向後相容**：回傳新物件，`steps[i]` 原有欄位完整保留，只多出 `verify`；
頂層多出 `verificationMode: 'dev+verify paired'`。舊消費端忽略即可。
`cli.js plan`、MCP `plan_tool_chain`、配方庫路徑（`validatedHow`）三條路徑一致覆蓋。

2026-12-22 起 `verify` 另有 `executable: false` 與 `concretize`：上面四欄是驗證**方向**，
系統不知道目標專案的測試框架，不能代為產生命令；由 agent 改寫成可執行檢查。

### 2.3 Agent 協作訊號（`core/tool-chain.js`，2026-12-22）

`planToolSet` 原本只回工具，融合引擎的 `decision`／`confidence` 在規劃途中被丟掉，
agent 無從判斷哪一步可信。現在每步保留並新增：

| 欄位 | 意義與 agent 該做的事 |
|---|---|
| `confidence`／`decision` | 融合引擎原始訊號 |
| `registryGap` | `no-match` 或無首選：工具庫沒有可靠對應 → 重寫該步再查，仍無則改用一般套件／官方 SDK |
| `lowConfidence` | 信心 < 0.30（`LOW_CONFIDENCE`）→ 對 `candidates` 逐一 explain 比對 |
| `candidates[].whenNotToUse` | 每個候選的第一條禁用場景，供快速淘汰 |
| `needsDecomposition`／`suggestedSubSteps` | 該步含列舉（、／與／和）→ 建議子步驟；**只建議不自動切**（「參與」等詞會被誤切） |
| `constraintHits` | 首選工具禁用場景裡的專有名詞（Vue、Windows…）出現在任務中 → 核對 |
| `needsAdaptation`／`candidates[].adaptation` | 該步非現成可用時，每個候選附可改造性（`core/adaptability.js`）：授權分類與義務、維護狀態、允許的改造方式、要 agent 回答的問題。系統只判定**前提**（能否合法改、誰維護），改哪裡與成本由 agent 判斷 |

整份另有 `decomposedBy`（agent／heuristic）、`crossStepIssues`（同一工具被多步選為首選）、
`agentChecklist`（依上述訊號產生的待辦）。agent 可用 `steps` 陣列（MCP）、`--steps="a|b"`（CLI）
或 `/api/chain` 的 `steps` 傳入自己拆好的步驟，此時不做啟發式切分、也不比對配方庫。

Web 工作台的「任務規劃」分頁（`web/task-planner.js`）把上述訊號畫成每步狀態卡，並可一鍵把拆步建議
回填步驟欄後重新規劃。需本機伺服器；GitHub Pages 靜態版只顯示等價的 CLI／MCP 用法（不做瀏覽器端降級規劃，
以免訊號與 CLI／MCP 不一致）。

## 三、工作流（Agent 該怎麼用）

```
新開發任務
  → ① 需求釐清（clarify_requirement / interview）
  → ② agent 自行拆步（一步一個關注點），擬「開發＋驗證」雙軌計畫（plan --steps / plan_tool_chain steps）
  → ③ 依 agentChecklist 處理缺口、低信心與跨步問題；對候選用四面向解說比對（explain / explain_tool）
  → ④ 彈性協同執行（verify-environment → install / invoke）
  → ⑤ 逐步用.verify 回驗
  → ⑥ 任務結束解耦清理（cleanup）
```

**紀律**：沒有驗證設計的開發步驟不算完整計畫。工具是手段，計畫是先決條件。

## 四、三端一致性與瀏覽器模組路徑

`core/explain.js` 與 `core/verification.js` 都是純函式，可被瀏覽器直接 import。
`web/app.js` 用 `./core/explain.js` 相對路徑引用——
`scripts/browser-module-graph.js` 會從瀏覽器入口遞迴展開相對 import 並複製到 `dist/core/`，
本機 dev 模式則由 `web/server.js` 的 `ROOT_PREFIXES` 從專案根 `core/` 供應。
兩邊都成立，不需要手動維護複製清單（見 HANDOFF 陷阱：手寫清單曾讓 Pages 白畫面）。

## 五、驗證紀錄（2026-12-19）

- `node --check`：cli.js／mcp-server.js／core/explain.js／core/verification.js／web/app.js 全通過。
- `node scripts/check-traditional.js --full <改動檔>`：全數無簡體字。
- `node scripts/build-web.js`：成功；`dist/core/explain.js` 已產出；瀏覽器模組圖解析無缺漏。
- 本機 dev 伺服器：`/` 與 `/core/explain.js` 皆 200。
- Playwright 實測：860 張工具卡都有解說按鈕；點擊後對話框開啟、四面向章節齊全、
  console 零錯誤；截圖確認版面無遮擋或溢出。

> 沙盒環境封鎖 node 子行程，`npm test` 無法在此執行；以上為等價的逐檔驗證。
