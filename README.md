# Tool-Calling 🔧⚡

> 一個幫你自動找工具、裝工具、用工具的全自動 AI 助手、多工具協同與知識圖譜系統

## 這是什麼？

想像你有一個 **全功能 AI 工具箱**，裡面收錄了 **868 個頂尖開源 AI 工具與 Agent 技能**（截至 2026-12-23，實際數量以 `registry/tools.json` 為準）：

- 📊 **數據與分析**：Grafana、Pandas-AI、PostHog、PyGWalker
- 📄 **簡報與檔案生產力**：AIPPT、NotebookLM2PPT、Docling、Reader3、PPT Master
- 🧠 **知識管理與圖譜**：Graphify、Ontology、RAGFlow、Awesome LLM Apps
- 🤖 **AI 框架與 MCP**：LangChain、Dify、CrewAI、AutoGen、Langflow
- 🕷️ **網頁爬蟲與擷取**：Crawl4AI、Firecrawl、Crawlee、Scrapy、Selenium、Playwright、BeautifulSoup4
- 🧪 **測試與自動化**：Playwright、n8n、Browser-Use
- 🎨 **多媒體與設計**：Stable Diffusion、ComfyUI、Canvas
- 還有更多……

**這個專案的作用就是：** 當你需要完成某項任務時，它能透過 **五維度競品重排矩陣** 自動為你篩選最適工具，透過 **多工具鏈規劃器** 組合多個工具協同運作，透過 **白話互動問答** 逼近真實需求，並且在執行驗證完成後 **自動解耦清理**，不為你的新專案增加任何維護負擔！

---

## 🔥 檢索引擎優化 (Phase 1-3, 2026-08-10)

本次更新對搜尋引擎進行了全面優化，主要成果：

| 優化專案 | 效能提升 | 說明 |
|---------|---------|------|
| triggerNormCache | +40-60% L2速度 | 觸發詞規範化快取 |
| 搜尋結果快取 | -90% 延遲 | 5 分鐘 TTL 記憶體快取 |
| ~~Web Worker~~ | 已移除 | 與 core/ 重複的第三套檢索實作，改用 `/api/search` |
| IndexedDB | 冷啟動 <100ms | 跨頁面持久化快取 |
| Fuzzy Matching | +15% 容錯率 | Levenshtein 距離模糊匹配 |
| 同義詞擴充 | 自動挖掘 | 41 個種子詞為基底，其餘由 trigger 共現自動挖掘；詞典由 `npm run build` 產生，規模會隨 registry 變動，請以 `core/synonyms.generated.js` 為準 |

詳細報告請見 [docs/search-engine-optimization.md](./docs/search-engine-optimization.md)
（原為「優化提案」與「優化報告」兩份，已於 2026-09-21 合併，含「建議 vs 實際」對照）

---

## 🎯 檢索準確度提升 (2026-09-16)

以評測集（`registry/eval-queries.json`，47 筆）量化，逐項驗證後才採用：

| 指標 | 改善前 | 改善後 |
|------|-------|-------|
| agent 引擎 Hit@1 | 11.9% | **38.1%** |
| fusion 引擎 Hit@1 | 7.1% | **38.1%** |
| 加上 LLM rerank | 43–48% | **73.8%** |
| 空集誠實率 | 80% | **100%** |

主要工作：

- **LLM rerank 後處理**：詞彙檢索對「語意跳躍」型查詢完全無能為力（semantic 類型 Hit@1 = 0%）。改為先召回 top-50 候選，再由 LLM 從中挑選最適者。候選範圍即天花板，實測 top-20 → 81.0%、top-50 → 95.2%。
- **trigger 詞彙擴充**：由工具自身描述產生「使用者會怎麼說」的檢索詞，覆蓋 693/699 筆工具（其餘 6 筆為擴充完成後才新增）。
- **鑑別力守門**：一個詞若已出現在多個工具，加入它只會稀釋區分力（實測擴充過度會使 Hit@1 從 11.9% 退步到 7.1%）。改以 document frequency 過濾，每批約剔除 50% 候選詞。
- **簡繁正規化**：LLM 產生的簡體詞（「浏览器」）與繁體查詢的 bigram 完全不重疊，造成靜默召回失敗。已全數轉為繁體並在產生端防止復發。<!-- allow-simplified：逐字引用要防治的簡體詞，該詞就是本行的說明對象 -->

**方法論**：所有改動均先診斷再實作，且每批擴充後重新量測。過程中三次「先診斷」都改變了原定方向——例如原本要補齊缺欄位，診斷後發現瓶頸其實是語意鴻溝。

---

## 🇨🇳 中文子功能層：集合工具底下的具體功能也查得到 (2026-11-01)

`cli.js index-subtools` 把 monorepo／skills 合集內部的子工具（awesome-copilot 有 636 個）索引進來後，實測發現**使用者用中文描述需求時，子功能層一個都命中不了**。

**根因在資料層，不在引擎調參**：subTools 只有英文描述，而中文查詢在 `search-engine.js` 會被切成單一 token（整句），整句不可能整段出現在子工具描述裡。三條引擎側的調參修法（放寬共現門檻／同義詞橋接／合併 L1.5）都經實測證明無效或退步。

**解法**：先用 LLM 為 subTools 產生繁體中文描述（`scripts/translate-subtools.js`），再讓 L2 的 subTool 比對認得中文欄位。

| 指標 | 改善前 | 改善後 |
|------|-------|-------|
| L2 引擎 monorepo Hit@1 | 0% | **75.0%** |
| fusion 引擎 monorepo Hit@1 | 5.0% | **15.0%**（Hit@3 5.0% → **80.0%**） |
| fusion 整體 Hit@1 | 54.5% | **55.2%** |
| L2 整體 Hit@1 | 9.4% | **14.1%** |
| direct／semantic／constrained／空集誠實率 | — | **完全持平**（不退步） |

關鍵設計（皆為端到端實測選定的值，非猜測）：

- **中文 bigram 斷詞**：subTool 比對改用專用斷詞（英文整段取出後依連字號拆細，因為 `oracle-to-postgres` 與空格分寫的名稱對不上）。
- **共現門檻改比例式**：bigram 一句話 10~20 個，「命中全部」等於不可能 → 比例 **0.25**（0.20 效果相同但讓 semantic 掉 0.8pt）。
- **功能詞 bigram 過濾**：「的X」「X的」「是什」不可能命中描述，卻會灌大門檻的分母 → 過濾後目標子工具命中從 7/20 升到 13/20。
- **CJK 長度門檻放寬到 2**：英文的 `length >= 3` 會把 2 字的中文 bigram 全部擋掉。
- **英文查詢行為完全不變**：所有改動只限在 subTool 比對內，中文欄位也只在查詢含中文時才比對。
- **L1.5 詞邊界**（2026-11-02）：trigger 命中必須是完整詞，`wasp` 不再命中 `owasp`、`java` 不再命中 `javascript`。實測修正前（當時的 287 題評測集）中有 14 筆命中屬子字串偽命中，修正後 m20「符合 OWASP 的安全要求」從被 `open-saas` 搶走變成正確回傳。

**擴大翻譯的尺子（2026-11-02）**：評測集升級 v1.6.0（287 → **327 題**），新增 40 題 monorepo 覆蓋 subTool 數量前 10 名的集合工具（每個 4 題）。評測腳本新增「依目標集合分組」與「集合是否已中文化 × 期望是否為集合本身」兩層分組，讓「擴大翻譯其餘 3,235 筆 subTool」可以用**配對 A/B** 量化：

| 分組 | 筆數 | L2 Hit@1 | fusion Hit@1 |
|---|---|---|---|
| 已中文化 × 期望＝集合本身 | 19 | 73.7% | 10.5% |
| **未中文化 × 期望＝集合本身** | **35** | **2.9%** | **5.7%** |

第二列就是擴大翻譯的基準端——把它拉到第一列的水準，就是擴大翻譯的邊際效益。

**擴大翻譯的實測結果（2026-11-03，3,237 筆落地，配對 A/B）**

48 個集合全數處理完畢，**3,237 筆中文描述**寫入 `registry/tools.json`（subTools 總數 3,871，有中文描述 83.6%）。用**同一份程式碼**跑擴大前（重建的 registry）與擴大後兩份評測：

| 指標 | before | after | Δ |
|---|---|---|---|
| L2 整體 Hit@1 | 12.9% | **14.2%** | **+1.3pt** |
| L2 monorepo Hit@1 | 28.3% | **33.3%** | **+5.0pt** |
| L2 monorepo Hit@3 | 31.7% | **46.7%** | +15.0pt |
| fusion monorepo Hit@3 | 41.7% | **55.0%** | **+13.3pt** |
| direct／semantic／constrained（fusion H1） | 69.7／50.4／61.5% | 69.7／50.4／61.5% | 持平 |
| 空集誠實率 | 10/10 | 10/10 | 持平 |

四象限（L2）：

| 分組 | 筆數 | Hit@1 | Hit@3 | Hit@5 |
|---|---|---|---|---|
| **未中文化 × 期望＝集合本身（目標組）** | 35 | 2.9% → **17.1%（+14.3）** | 5.7% → **31.4%（+25.7）** | 5.7% → **34.3%（+28.6）** |
| 已中文化 × 期望＝集合本身（對照組） | 19 | 73.7% → 63.2% | 78.9% → 78.9% | 78.9% → 78.9% |

對照組的 **Hit@5 完全不動** → 期望的集合沒有找不到了，掉的只是 #1 排名（19 題中 15 題仍居首；4 題被 L1.5 trigger 整串命中的專用工具攔截）。

**同時修掉的一個真回歸**：擴大翻譯讓集合工具的「碰巧提到關鍵詞」變多，集合的分數原本是**加總** → 一個 798 個 subTool 的集合只要有十幾個描述提到「簡報」就撞到 6 分上限，把專用工具 `ppt-master` 的冠軍搶走。已改為**專精優先**：分數由「最相關的那一個子功能」決定，其餘只給 25% 權重，且「廣度」只計**最相關子功能尚未涵蓋的詞彙**、且只計**至少命中 2 個詞彙**的子功能（單詞命中是巧合，不是佐證）。守門見 `tests/search-subtool-concentration.test.js`。

**目前的天花板**：`core/retrieval-fusion.js` 的 agent 引擎看不到 subTools，其晉升規則會覆蓋 L2 的冠軍（實測三種保護規則都會讓既有題型退步，因此維持原狀）。要再往上，需要讓 agent 引擎本身看得見 subTools。

---

## ⚡ 核心亮點功能

1. 🌌 **Obsidian 風格 2D / 3D 雙視角動態知識圖譜 (Interactive Knowledge Graph)**：
   - 整合 868 個 AI 工具與技能的深層拓撲星系，支援 2D Vis.js 平面與 3D Three.js 宇宙視角無縫切換。
   - **第一性原理零位移縮放 (Zero-Drift Mouse Pivot Zoom)**：滾輪縮放時精確鎖定滑鼠當前游標位置，支援 `0.05x ~ 20.0x` 雙向縮放，完全 0 像素偏移。
   - 支援 18 個領域分類篩選、多關鍵字即時檢索、一鍵「🔄 重置全景視角」與抽屜式詳細資料卡。
2. 🗺️ **複雜任務多工具鏈自動規劃 (Tool Chain Planner)**：
   - 專案開發往往需要多個工具協同（例如：`網頁爬蟲` + `LLM RAG 清洗` + `簡報生成`）。
   - 自動將長任務 Prompt 拆解為 DAG 執行串流程圖，定義輸入／輸出 Data Flow 介面與備選競品。
   - **開發＋驗證雙軌**：每個開發步驟都配對驗證方法、檢查、通過條件與反向檢查，確保「做完」等於「做對」。
   - **系統定位**：做為工具箱，先讓 agent 擬定開發與驗證計畫，再接入本系統調度工具——工具是手段，計畫是先決條件。
   - 🎬 **影片式四面向工具解說**：`explain` / `explain_tool` / Web 工具卡「解說」按鈕共用同一份解說層 (`core/explain.js`)，把原始欄位組裝成連貫的四面向——定位與痛點／安裝與用法／適用與限制／競品比較。顯示優先繁體譯文，但不覆寫原文欄位（原文是檢索索引與 rerank 內容）。
3. 🏆 **五維度競品適配重排矩陣 (5D Disambiguation Matrix)**：
   - 解決同類工具混淆問題（如 6 大網頁爬蟲工具之選擇）。
   - 計算程式語言對齊 (+30%/-35%)、下游場景匹配 (RAG/E2E/Pipeline)、禁用場景硬性門禁 (Negative Constraints -60%) 與 GitHub Stars 加權。
4. 💬 **親和白話需求導向互動引導問答 (Jargon-Free Interactive Interview)**：
   - 徹底剔除生澀專業術語！當需求模糊時，透過 3 步直覺情境問答（開發語言、真實用途、網頁動態畫面）主動逼近用戶真實需求。
5. 🛡️ **沙盒環境預檢與安全調用驗證器 (Pre-flight Sandbox Validator)**：
   - 一鍵預檢本機 `Node.js`, `Python`, `pip`, `npx`, `Git`, `Docker` 相依環境準備狀況。
6. 🔥 **雲端 Auto-Trending 自動探勘管線**：
   - 連線 GitHub Search API 自動探勘新漲星熱門 AI Agent 與 MCP 專案。
7. 📈 **每週漲星排行榜 (Weekly Star Trending)**：
   - 基於固定追蹤池（2,689 repos）與歷史快照，計算真實的週漲星數，每週自動入庫高潛力新工具。
   - **雙週展示**：同時展示「上週完整數據（LAST WEEK，列入工具箱納入判斷）」與「本週迄今即時數據（THIS WEEK，進行中，不列入判斷）」，清晰區隔正式與預覽數據。
   - 嚴格遵守 ISO-8601 World Week 國際標準（週一 00:00:00 UTC → 週日 23:59:59 UTC）。
8. 🔄 **啟動自動按需更新與介面即時重新整理 (Startup Auto-Update & Live Refresh)**：
   - 本地伺服器每次啟動 (`npm start`) 時自動檢查是否跨日或跨週，背景非阻塞式抓取 GitHub 最新 Star 數據。
   - 網頁介面每週漲星榜頂部提供「🔄 重新整理當日即時數據」按鈕，隨時一鍵取得當日最新 Star 增量。

---

## 🚀 CLI 完整指令指南

開啟指令提示字元（CMD / PowerShell），即可調用全功能 CLI：

```bash
# 最常見用法
node cli.js search "Python RAG 網頁爬蟲"
node cli.js plan "抓取動態網頁內容，並轉成簡報"
node cli.js interview "網頁爬蟲"
```

### 指令對照表

| 功能類別 | CLI 指令 | 說明 |
|---------|----------|------|
| 核心指令 | `node cli.js search "<查詢>" [-c 分類] [--no-rerank]` | 搜尋最適工具（自然語言 + 分類過濾；設定 API key 時自動啟用 LLM rerank，`--no-rerank` 可停用） |
| 核心指令 | `node cli.js plan "<長任務>" [--steps="步驟一\|步驟二"] [--json]` | 多工具鏈 DAG 規劃（每步附開發＋驗證雙軌設計與協作訊號：信心度、工具庫缺口、拆步建議、跨步檢查、Agent 待辦；`--steps` 由 agent 自行拆步） |
| 核心指令 | `node cli.js interview "<需求>"` | 白話互動問答 |
| 核心指令 | `node cli.js compare <id1> <id2>` | 工具比較 |
| 核心指令 | `node cli.js invoke <id> [args...]` | 在 Docker 沙盒中安全執行工具（自動安裝） |
| 核心指令 | `node cli.js install <id>` | 取得工具原始碼到 `.temp/` 暫時目錄 |
| 技能管理 | `node cli.js find-skill "<關鍵詞>" [-n 數量]` | 搜尋 Agent Skills（支援 skills.sh 與 GitHub 多來源聚合） |
| 技能管理 | `node cli.js install-skill <skill-id>` | 安裝 Agent Skill |
| 技能管理 | `node cli.js list-skills` | 列出已安裝的 Skills |
| 核心指令 | `node cli.js cleanup` | 移除所有暫時工具，復歸系統 |
| 核心指令 | `node cli.js export-dataset [path]` | 匯出 Telemetry 作為 LLM 微調資料集 |
| 管理指令 | `node cli.js list [-c 分類]` | 列出所有已註冊工具（可依分類過濾） |
| 管理指令 | `node cli.js info <id>` | 查看工具詳細資訊（原始欄位） |
| 管理指令 | `node cli.js explain <id>` | 影片式四面向解說（定位／用法／限制／競品） |
| 管理指令 | `node cli.js add <github-url>` | 新增工具（自動解析類型：tool/resource/monorepo） |
| 管理指令 | `node cli.js batch-add <file>` | 從檔案批次新增（多行 URL，自動分類與去重） |
| 管理指令 | `node cli.js remove <id\|url>` | 移除工具 |
| 管理指令 | `node cli.js index-subtools <id>` | 深層掃描並索引大補帖內部的子工具 |
| 管理指令 | `node cli.js validate` | 驗證工具庫格式（0 錯誤才可提交） |
| 管理指令 | `node cli.js health-check` | 檢查所有工具 URL 可用性 |
| 探勘指令 | `node cli.js discover-trending` | 雲端 Auto-Trending 自動探勘熱門工具 |
| 環境指令 | `node cli.js verify-environment` | 沙盒環境預檢（Node/Python/Docker 等） |

### npm scripts 對照表

| npm script | 指令 | 說明 |
|-----------|------|------|
| `npm run validate` | `node cli.js validate` | 工具庫完整性驗證 |
| `npm run check-mece` | `node scripts/check-mece.js` | MECE 分類原則檢查 ＋ 來源一致性守衛 |
| `npm run docs:sync` | `agents:init` + `categories:sync` + README 工具數 | 工具數變動後一次同步所有文件（每週探勘會自動執行） |
| `npm run categories:sync` | `node scripts/sync-categories.js` | 重生分類衍生檔（schema enum、文件統計表） |
| `npm run categories:check` | `node scripts/sync-categories.js --check` | 檢查衍生檔是否同步（CI 門禁） |
| `npm run rescan-classification` | `node scripts/rescan-classification.js` | 全庫分類重掃（唯讀差異報告） |
| `npm run enrich` | `node scripts/enrich-registry.js` | 補齊工具詮釋資料 |
| `npm run reclassify` | `node scripts/hook-reclassify.js` | 全盤分類重構（建議模式） |
| `npm run trending` | `node scripts/trending-weekly.js` | 每週漲星探勘 |
| `npm run start:local` | `node scripts/start-local.js` | 一鍵啟動本地工作台（自動偵測資料過期→必要時跑 trending+build→背景啟動→驗證 HTTP） |
| `npm run start:local:dev` | `node scripts/start-local.js --dev` | 一鍵啟動 dev 模式（服務 web/，前端改動即時生效） |
| `npm run start:local:force` | `node scripts/start-local.js --force-trending` | 無條件跑 trending+build 後再啟動 |
| `npm run daemon` | `node scripts/sync-daemon.js` | 背景 Star 同步精靈 |
| `npm run mine-synonyms` | `node scripts/mine-synonyms.js` | 挖掘同義詞詞典 |
| `npm run lint:wiki` | `node scripts/lint-wiki.js` | 知識編譯詞檔體檢（唯讀：來源漂移／幽靈詞條／缺詞條／雙重否定殘留；未掛進 `npm test`） |
| `npm test` | `node scripts/check-syntax.js && node scripts/check-utf8.js && node scripts/check-duplicate-ids.js && node scripts/check-traditional.js && node scripts/check-traditional.js --full --code && node --test --test-concurrency=1 tests/*.test.js` | 執行單元測試（含繁體書寫門禁，無外部依賴） |
| `npm run check:lang` | `node scripts/check-traditional.js` | 繁體門禁：檢查相對 HEAD 的新增行與未追蹤檔 |
| `npm run check:lang:commits` | `node scripts/check-traditional.js --commits HEAD~5..HEAD` | 繁體門禁：檢查 commit 訊息（無法豁免，改寫歷史才能修） |
| `npm run test:integration` | `node --test --test-concurrency=1 tests/*.test.js` | 含整合測試（需 `npx skills` CLI 與網路） |
| `npm start` | `node web/server.js` | 啟動精密儀表數據工作台 (http://localhost:3000) |
| `npm run mcp` | `node mcp-server.js` | 啟動 MCP 伺服器 |
| `npm run plugin:install` | `node scripts/install-plugin.js` | 一鍵安裝為各 Agentic IDE 的外掛（`--list` 查看支援矩陣） |

---

## 🔌 作為 Agentic IDE 外掛（任意 IDE 通用）

本專案可作為外掛掛載到 **任何支援 MCP 的 Agentic IDE**（Claude Code、Cursor、Gemini CLI、Codex、Windsurf、Antigravity、VS Code、Cline、Kiro、Zed、Trae、Roo Code、OpenCode 等），並於 Web UI「AI Agents 使用指南」分頁提供 12 款桌面版 AI Agents（含 Agnes Code、ChatGPT Classic、DeepSeek Harness、KiroCrew、MiniMax Code、Qoder、WorkBuddy AI 等）的專屬接入步驟與一鍵複製設定：

```bash
npm run plugin:install -- --list                              # 查看支援矩陣
npm run plugin:install -- --ide all --scope global --dry-run  # 預覽
npm run plugin:install -- --ide all --scope global            # 全域安裝
npm run plugin:install -- --ide claude --scope project --with-skills  # 專案級 + 行為 SOP
```

安裝後重啟 IDE 即可使用 13 個 MCP 工具（搜尋工具庫、多工具鏈規劃、需求釐清等）。
完整矩陣與手動設定方式請見 [docs/PLUGIN-INSTALL.md](./docs/PLUGIN-INSTALL.md)。

---

## 📁 檔案結構

```
Tool-Calling/
├── core/               # 核心模組
│   ├── search-engine.js     # 三層檢索引擎 (L1-L3)
│   ├── categories.js        # 分類單一來源載入器
│   ├── synonyms.generated.js # 同義詞詞典（由 mine-synonyms.js 自動產生）
│   ├── telemetry.js         # 使用統計
│   └── ...
├── web/                # 前端精密儀表數據工作台
│   ├── app.js              # 主應用（server 檢索 + 快取）
│   ├── agents-guide.js     # 桌面版 AI Agents 使用方法與接入指南
│   ├── server.js           # 本地伺服器（/api/search 走 core/ 檢索引擎）
│   ├── persist-cache.js    # IndexedDB 持久化快取
│   ├── behavior-tracker.js # 使用者行為追蹤
│   ├── style.css           # 精密儀表板高對比樣式
│   └── index.html          # UI 介面
├── scripts/            # 自動化腳本
│   ├── mine-synonyms.js    # 同義詞挖掘
│   ├── sync-categories.js  # 分類衍生檔產生器
│   ├── build-web.js        # 建構 dist（同步知識圖譜與資產）
│   ├── generate-knowledge-graph.js # 100% OLED 純黑實心知識圖譜產生器
│   └── check-mece.js       # MECE 分類檢查 ＋ 來源一致性守衛
├── registry/           # 工具函式庫（單一真理來源）
│   ├── categories.json   # 18 個分類的單一機器可讀來源
 │   ├── tools.json        # 868 工具（截至 2026-12-23）
│   ├── eval-queries.json # 評測集 v1.3.0（267 題）
│   └── compiled-entries.json # 知識編譯詞條（744 筆＝Tier 1 732＋Tier 0 12；新工具需重跑 compile:wiki）
├── docs/               # 文件（依主題分類的索引見 docs/README.md）
│   ├── README.md               # ⭐ docs 索引（現行／研究／歷史三類）
│   ├── WIKI-COMPILER.md         # 知識編譯器：解析邏輯 + 配對邏輯
│   ├── LLM-WIKI-BLUEPRINT.md    # 外部藍圖全文對照
│   ├── CLASSIFICATION.md        # 分類判定規則（衍生檔，勿手改）
│   └── CATEGORY-SYSTEM.md       # 分類統計（衍生檔，勿手改）
└── tests/              # 測試
    └── *.test.js       # 61 個測試檔，跑 `npm test` 看最新計數
```

> 各目錄的完整說明與文件清單，請見 [docs/README.md](./docs/README.md)。
> 根目錄另有 `HANDOFF.md`（交接：現況、陷阱、設計決策）與
> `DEV_LOG.md`（依時間排序的開發日誌）。

---

## ✅ 品質門禁

提交前必須通過：

```bash
npm test                          # 單元測試（無外部依賴，項數以實際輸出為準）
node scripts/check-syntax.js      # 語法守門：全部 .js 跑 node --check
node scripts/check-utf8.js        # UTF-8 編碼物理防護門禁 (0 個 U+FFFD)
node scripts/check-duplicate-ids.js # 全站 HTML ID 唯一性門禁 (0 個重複)
node cli.js validate              # 工具庫 100/100 詮釋資料品質門禁 (0 錯誤)
npm run check-mece                # MECE 完整度 ＋ 分類來源一致性守衛
npm run categories:check          # 分類衍生檔是否與 categories.json 同步
node scripts/rescan-classification.js --ci  # 全庫重掃，Tier 1 必須為 0
```

> 📌 **測試分層（2026-09-12 起）**：`npm test` 已與外部依賴切開，不呼叫 `npx`、不打網路，
> 因此可在離線與沙盒環境中穩定執行。需要 `npx skills` CLI 與 GitHub API 的整合測試
> 另以 `npm run test:integration` 執行（項數以實際輸出為準）。

---

> Developed by Wesley Chang, August-2026.  
> Tool-Calling v2.0 - 868 個工具（截至 2026-12-23）、自動挖掘同義詞、即時更新與雙週趨勢
---

## 🌐 網頁版 UI

啟動本地數據工作台（**一鍵自動化：`npm run start:local`**）：

```bash
# 推薦：一鍵啟動（自動偵測資料過期 → 必要時跑 trending+build → 背景啟動 → 驗證 HTTP）
npm run start:local

# dev 模式（前端改動即時生效，服務 web/ 而非 dist/）
npm run start:local:dev

# 無條件同步最新資料後再啟動（GitHub 探勘會消耗 API 配額）
npm run start:local:force

# 傳統手動方式（不自動同步資料）
npm start

# 開啟瀏覽器訪問
# 主工作台：http://localhost:3000
# 3D/2D 知識圖譜：http://localhost:3000/knowledge-graph.html
```

### 為什麼要 `start:local`？
整合 2026-10-24 實測踩坑的常規流程，避免以下常見問題：

| 問題 | 如何避免 |
|---|---|
| 資料過期未偵測 | `start:local` 自動比對 `weekly-trending.json` 的 `lastUpdated`，超 24h 即觸發 `trending`+`build` |
| `Start-Process` 解析 node 失敗 | 改用 `cmd /c start /b` 脫離 shell，獨立持續運行 |
| 正式模式改動不反映 | 過期時自動 build 同步 dist/，否則檢查 dist/index.html 存在性 |
| shell 超時杀掉服務 | `start /b` 不受 15s 超時影響 |
| 啟動結果不明確 | 輸出 PID、停止指令、HTTP 狀態，寫 `.agnes/dev-server.log` |

> **停止指令**：`Stop-Process -Id <PID> -Force`（PID 見啟動輸出或 `.agnes/dev-server.log`）

> ⚠️ **重要**：不要直接打開 `web/index.html`（file:// 協議不支援 ES Module），必須透過 HTTP Server 才能正常載入！

不想在本機跑？直接用線上版：

| 版本 | 網址 | 能力 |
|---|---|---|
| **工具選用工作台**（完整版） | https://653536468db14d6c83b3457c6f855340.sg.agentos-app.run | 即時搜尋、排行榜、遙測回流、「加入工具庫」提名（掃描＋LLM 充實在瀏覽器端完成，結果開 PR 進 CI） |
| GitHub Pages（靜態展示版） | https://chun-chieh-chang.github.io/Tool-Calling/ | 工具庫瀏覽、知識圖譜、排行榜——唯讀，無後端 API |

網頁版提供：
- 📊 **精密儀表板總覽** - 高對比度統計圖表與分類概覽
- 🔧 **工具目錄列表** - 完整的工具瀏覽與搜尋
- 🔥 **每週漲星榜** - GitHub 熱門 AI 工具排行，雙週展示（上週完整 + 本週迄今）
- 🌐 **互動式知識圖譜** - 100% OLED 純黑 3D/2D 可視化工具關係網絡
