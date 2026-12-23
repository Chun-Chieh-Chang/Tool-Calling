# 真實專案實測：agent 用 Tool-Calling 選工具（2026-12-23）

> 目的：回答「agent 擬好計畫後，用本系統選工具，選得準不準？怎麼用才選得準？」
> 評測集分數只是替身；這份實測直接看真實開發情境。

## 結論

| | 基準：直接採用 `plan_tool_chain` 的首選 | 照補強後的 SOP 覆核 |
|---|---|---|
| 庫裡有合適工具的 20 步 | 首選正確 **8 步（40%）**，前 3 名內有正解 13 步（65%） | 選對 **17 步（85%）**，部分正確 1 步，漏 2 步 |
| 庫裡沒有合適工具的 8 步 | 系統全部判 `no-match`（8/8） | 全部正確判定庫缺、改用一般套件，沒有硬套錯誤候選 |

1. **信心訊號不能代替判斷。** 系統判「採用」（`adopt`／`adopt-with-warning`）的 11 步中，首選真的合適只有 5 步（45%）；
   另有 3 步首選正確卻判 `no-match`。`no-match` 唯一可靠的用途是「庫缺」：8 個真正的缺口全部被標出。
2. **改善全部來自 agent 端，引擎沒改**：寫步驟時帶技術名（例：「用 Playwright 寫 Next.js 的 E2E 測試」），
   以及每一步讀說明覆核用途（剔除了 rapid-mlx、excel-to-html、step-37-flash 等系統判採用的錯誤首選）。
   補強已寫進 `skills/tool-calling/SKILL.md` 第 3 階段與 `search_tools`／`plan_tool_chain` 的工具說明。
3. **協議補不了的缺口：集合子技能浮不上來。** 漏掉的 2 步（Sentry、agent 追蹤）合適工具都只存在集合的子技能裡；
   查詢直接寫「Sentry」也沒把含 Sentry 技能的集合排進前 5。這是引擎問題（見「後續」）。

> **更正（2026-12-23，同日）**：初版把 S4.1 判為「集合內有 React Native 技能」，經查那兩個技能是 Zoom 會議 SDK 的 React Native 版，
> 不是建立 App 用的，S4.1 改判庫缺。初版數字為 21 步／38%／81%／漏 3 步。

## 方法

- **情境**：6 個開發任務，由 agent 擬、使用者審核：Next.js＋Postgres SaaS（基準）、FastAPI RAG、多 agent 客服、
  PDF 合約轉 Excel 與簡報、React Native App、競品價格監控。共 28 步，一步一個關注點。
- **基準**：照一般 agent 會寫的步驟（只用任務本身提到的技術詞）呼叫 `plan_tool_chain` 同一條路徑（`planToolSet`＋`attachVerification`），記錄首選與前 3 名。
- **判準**：逐步在整個工具庫（含集合子技能）搜尋最合適的工具，讀說明後判定；庫裡沒有就記為「庫缺」。判準與理由逐步列在下表「說明」欄。
- **協議**：扮演 agent，只用常見技術名改寫步驟（不偷看工具庫內容），用 `search_tools` 同一套融合檢索取前 5 名與 `matchedSubTools`，照三問覆核後選定。

## 限制（請一併閱讀）

- **判斷者是我（agent）**：「合不合適」沒有第二位評審。每步理由都寫在表內，供稽核。
- **樣本內測試**：補強規則是從同一批 28 步歸納出來的，85% 偏樂觀。需要用新的真實專案再測。
- **樣本小**：6 個任務、28 步，只能當方向，不是統計結論。
- **改寫依賴 agent 的技術知識**：agent 若不知道該用 Playwright 或 Sentry，改寫這一步的效益就打折。

## 後續（需使用者決定）

1. **集合子技能的具名比對**：查詢含子技能名稱（例：Sentry）時，應讓該集合浮上來並帶出該技能。影響本次 1／20 步；
   全部 357 個查詢中，名稱詞只出現在集合的命中只有 4 個（2 個會改善、2 個可能誤推），價值有限。
2. **信心校準**：讓 `adopt`／`no-match` 能區分對錯；目前 `adopt` 的精確度約 45%。
3. **驗證設計**：`verify` 目前是通用模板（「檢視產出是否符合格式」），通過條件只是重述工具用途；agent 仍須自行改寫成可執行檢查。

## 逐步結果

#### S0：新專案：Next.js + Postgres 的 SaaS 後台，含登入、Stripe 訂閱付款，部署到 Vercel，需要 E2E 測試與資安檢查

| 步 | 原始步驟 → 基準第一名（系統判定） | 基準 | 協議改寫後的查詢 → 最終選擇 | 協議 | 說明 |
|---|---|---|---|---|---|
| S0.1 | 設計 Postgres 資料表結構並產生 migration → `postgres-mcp`（adopt-with-warning） | ✅ | 用 Prisma 或 Drizzle 設計 Postgres schema 與 migration → claude-skills（Migration Architect／Database Schema Designer） | ✅ | 庫缺 Prisma/Drizzle 等 migration 工具；postgres-mcp 可查結構；集合內具名技能比 postgres-mcp 更貼近 migration；原判準只列了 postgres-mcp，覆核時發現更合適者 |
| S0.2 | 用 React 建立管理後台的 UI 元件 → `directus`（adopt-with-warning） | ❌ | 用 shadcn/ui 與 Tailwind 建立 React 管理後台元件 → shadcn-ui | ✅ | directus 是無頭 CMS／API 產生器，不是 UI 元件 |
| S0.3 | 串接 Stripe 訂閱付款與 webhook → `open-saas`（adopt） | ⚠️ | 串接 Stripe Checkout 訂閱付款與 webhook → claude-skills（Stripe Integration Expert） | ✅ | open-saas 是整套 Wasp 範本，會與既有 Next.js 衝突；Stripe 技能在 claude-skills、openai-plugins 集合內；第一名 open-saas 是 Wasp 範本，技術棧衝突剔除；改採集合內具名技能 |
| S0.4 | 用瀏覽器自動化撰寫並執行端對端 E2E 測試 → `selenium`（no-match） | ✅ | 用 Playwright 寫 Next.js 的 E2E 測試 → playwright | ✅ | selenium 可用，Playwright 較適合現代 Next.js；系統判 no-match，但說明完全對得上 |
| S0.5 | 對程式碼與相依套件做資安弱點掃描 → `claude-code-cybersecurity-skill`（no-match） | ❌ | 用 SCA 掃描 npm 相依套件弱點；用 SAST 掃描程式碼安全漏洞 → codex-security（SAST）＋ openai-plugins（Resolve Dependency Alert） | ✅ | claude-code-cybersecurity-skill 是進攻性安全技能；拆成 SAST 與 SCA 兩查 |
| S0.6 | 設定 CI/CD 並部署到 Vercel → `oh-my-hermes-salomondiei08`（no-match） | ❌ | 部署 Next.js 到 Vercel；設定 GitHub Actions CI 跑測試 → vercel-agent-skills ＋ gh-fix-ci | ⚠️ | Vercel Deploy 技能在 openai-codex-skills 集合內；oh-my-hermes 離題；vercel-agent-skills 說明籠統、無法確認含部署；gh-fix-ci 是除錯失敗的 CI 而非建立 CI；openai-codex-skills 的 Vercel Deploy 技能沒浮上來 |
| S0.7 | 做 PR 程式碼審查 → `pr-agent`（adopt-with-warning） | ✅ | 用 AI 做 GitHub PR 程式碼審查 → pr-agent | ✅ | 第一名 gh-address-comments 是處理審查意見，不是做審查，剔除 |

#### S1：為既有 FastAPI 服務加 RAG 問答：文件切塊、向量資料庫、LLM 回答、評測答案品質

| 步 | 原始步驟 → 基準第一名（系統判定） | 基準 | 協議改寫後的查詢 → 最終選擇 | 協議 | 說明 |
|---|---|---|---|---|---|
| S1.1 | 把文件切塊並建立 embedding → `tencentdb-agent-memory`（adopt-with-warning） | ❌ | 用 LlamaIndex 或 LangChain 做文件切塊與 embedding → llama-index | ✅ | tencentdb-agent-memory 是 agent 記憶中心；剔除 agents-course（課程）、tencentdb-agent-memory（記憶中心） |
| S1.2 | 選用向量資料庫儲存與檢索 → `langchain`（adopt） | ✅ | 用 Qdrant 或 pgvector 向量資料庫做相似度檢索 → langchain | ✅ | 庫缺獨立向量資料庫；langchain 有向量庫整合；庫缺獨立向量資料庫，用框架的向量庫整合 |
| S1.3 | 在 FastAPI 中串接 LLM 生成回答 → `rapid-mlx`（adopt-with-warning） | ❌ | 在 FastAPI 端點呼叫 LLM 產生 RAG 回答 → langchain | ✅ | rapid-mlx 是 Apple 本機推理；langflow 是視覺化平台；剔除 rapid-mlx（Apple 本機推理） |
| S1.4 | 評測 RAG 回答品質與檢索準確度 → `ragflow`（no-match） | — 庫缺 | 用 Ragas 評測 RAG 回答忠實度與檢索命中率 → （庫缺）改用 Ragas 套件 | ✅ 判庫缺 | 庫缺 RAG 評測工具（ragas、deepeval 等） |

#### S2：多 agent 客服自動化：意圖分類、查訂單 API、轉人工、對話紀錄

| 步 | 原始步驟 → 基準第一名（系統判定） | 基準 | 協議改寫後的查詢 → 最終選擇 | 協議 | 說明 |
|---|---|---|---|---|---|
| S2.1 | 設計多 agent 協作架構 → `claude-skills`（adopt-with-warning） | ❌ | 用 LangGraph 或 CrewAI 建立多 agent 客服工作流 → langgraph | ✅ | 系統給集合 claude-skills 且判採用 |
| S2.2 | 對使用者訊息做意圖分類 → `runcomfy-intent-skills`（no-match） | — 庫缺 | 用 LLM 做客服訊息意圖分類 → （庫缺）直接用 LLM 分類 | ✅ 判庫缺 | 庫缺意圖分類工具（通常用 LLM 本身）；runcomfy-intent-skills 是圖像品牌路由；剔除 runcomfy-intent-skills（圖像品牌路由） |
| S2.3 | 讓 agent 呼叫訂單查詢 API → `lark-cli`（no-match） | ❌ | 讓 agent 用 function calling 呼叫訂單查詢 REST API → 沿用 S2.1 的 langgraph（tool calling） | ✅ | 系統找到 API 清單（public-apis），不是 tool calling 框架；檢索仍只找到 API 清單；靠「跨步沿用」規則 |
| S2.4 | 無法處理時轉接真人客服 → `step-37-flash`（no-match） | — 庫缺 | agent 無法處理時 human-in-the-loop 轉接真人客服 → （庫缺）自建轉接邏輯 | ✅ 判庫缺 | 庫缺轉真人機制；剔除 step-37-flash（系統判採用，但它是模型） |
| S2.5 | 保存並追蹤 agent 對話紀錄 → `context-hub-skill`（no-match） | ❌ | 用 Langfuse 或 OpenTelemetry 追蹤 agent 對話與工具呼叫 → （判庫缺）改用 Langfuse／OpenTelemetry 套件 | ❌ | 只有集合內的 Phoenix Tracing／Observability 技能；庫內其實有集合技能（Phoenix Tracing、Observability），沒浮上來 |

#### S3：批次把 PDF 合約轉成結構化資料，產生 Excel 報表與摘要簡報

| 步 | 原始步驟 → 基準第一名（系統判定） | 基準 | 協議改寫後的查詢 → 最終選擇 | 協議 | 說明 |
|---|---|---|---|---|---|
| S3.1 | 從 PDF 合約擷取文字與表格 → `pdf-inspector`（no-match） | ✅ | 從 PDF 擷取文字與表格轉成 Markdown → pdf-inspector 或 markitdown | ✅ | 正解第一名，卻判無匹配 |
| S3.2 | 把合約欄位抽成結構化 JSON → `obsidian-skills`（no-match） | — 庫缺 | 用 LLM 結構化輸出把合約條款抽成 JSON → （庫缺）LLM 結構化輸出；claude-legal-skill 可輔助條款辨識 | ✅ 判庫缺 | 庫缺結構化擷取工具 |
| S3.3 | 產生 Excel 報表 → `excel-to-html`（no-match） | ❌ | 用 Python 產生 xlsx Excel 報表 → officecli | ✅ | excel-to-html 方向相反；剔除 exceltohtml／excel-to-html（方向相反） |
| S3.4 | 根據資料自動產生摘要簡報 → `khunotebooklmmcp`（adopt-with-warning） | ❌ | 把資料自動產生 PowerPoint pptx 簡報 → ppt-master 或 slidesmaker | ✅ | khunotebooklmmcp 是 NotebookLM 筆記，卻判採用 |

#### S4：React Native 手機 App：登入、推播通知、當機回報、上架前測試

| 步 | 原始步驟 → 基準第一名（系統判定） | 基準 | 協議改寫後的查詢 → 最終選擇 | 協議 | 說明 |
|---|---|---|---|---|---|
| S4.1 | 建立 React Native 專案與登入流程 → `ant-design-icons`（no-match） | — 庫缺 | 用 Expo 建立 React Native App 與登入 → （判庫缺）照 Expo 官方文件 | ✅ 判庫缺 | 庫缺：集合內的「React Native」技能是 Zoom SDK，不是建 App 用（初版誤判為有）；第一名 react-best-practices 是網頁 React |
| S4.2 | 實作手機推播通知 → `phone-harness`（no-match） | — 庫缺 | 用 Firebase Cloud Messaging 實作推播通知 → （庫缺）Firebase 官方 SDK | ✅ 判庫缺 | 庫缺推播通知工具 |
| S4.3 | 整合當機回報與錯誤監控 → `harness-sdk`（no-match） | ❌ | 整合 Sentry 做 React Native 當機回報 → （判庫缺）Sentry 官方 SDK | ❌ | Sentry 只有集合內技能；庫內有集合技能（Sentry），查詢寫了 Sentry 仍沒浮上來 |
| S4.4 | 上架前做手機端自動化測試 → `phone-harness`（no-match） | — 庫缺 | 用 Detox 或 Maestro 做 React Native E2E 測試 → （庫缺）Detox／Maestro | ✅ 判庫缺 | 庫缺 Appium／Detox／Maestro；前 5 名全是網頁 React 工具，全部剔除 |

#### S5：每日監控競品價格：爬取網站、存 Postgres、排程、異常發 Slack 通知

| 步 | 原始步驟 → 基準第一名（系統判定） | 基準 | 協議改寫後的查詢 → 最終選擇 | 協議 | 說明 |
|---|---|---|---|---|---|
| S5.1 | 爬取競品網站的價格資料 → `firecrawl`（no-match） | ✅ | 用 Playwright 或 Crawl4AI 爬取電商網站價格 → firecrawl 或 crawl4ai | ✅ | 正解第一名，卻判無匹配 |
| S5.2 | 把資料存進 Postgres → `postgres-mcp`（adopt-with-warning） | ✅ | 把爬到的資料寫入 Postgres → postgres-mcp | ✅ |  |
| S5.3 | 設定每日排程執行 → `openworker`（no-match） | — 庫缺 | 用 cron 或 GitHub Actions 每日排程執行爬蟲 → （庫缺）cron 或 GitHub Actions | ✅ 判庫缺 | 排程一般用 cron／GitHub Actions；庫內無對應；剔除 best-deals-bot（是應用，不是排程工具） |
| S5.4 | 價格異常時發送 Slack 通知 → `awesome-n8n-templates`（adopt-with-warning） | ✅ | 價格異常時透過 Slack webhook 發通知 → awesome-n8n-templates，或直接呼叫 Slack webhook | ✅ |  |
