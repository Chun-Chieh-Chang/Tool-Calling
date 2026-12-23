---
name: tool-calling
description: 工具箱＋Agent 協作調度系統。當用戶說「啟動全自動工具調用模式」、使用 /tc 或 /tool-calling、詢問「有什麼工具可以…」、要「先擬開發與驗證計畫再選工具」、或需要多工具協同開發時觸發。提供完整工具庫的三層檢索、五維度競品重排、影片式四面向工具解說、開發＋驗證雙軌規劃、白話需求釐清與任務完成後的自動解耦清理。
---

# Tool-Calling — 工具箱與 Agent 協作調度

> **系統定位**：本系統是**工具箱**，不是單一功能。使用者帶著新專案／新任務進來時，
> 先請 agent 擬定**開發與驗證計畫**，再接入本系統調度多種可用工具、合理規劃，
> 把工具精準運用於該任務。工具是手段，計畫是先決條件。
>
> **觸發方式**：「啟動全自動工具調用模式：[任務描述]」、`/tc <需求>`、`/tool-calling <需求>`、
> 或任何「找工具／選工具／講解工具／多工具協同／先擬計畫」類需求。
> 工具實際數量以 `registry/tools.json` 為準。

## 核心工作流（新開發任務的標準路徑）

```
新開發任務
  → ① agent 擬「開發＋驗證」雙軌計畫
  → ② 接入本系統：檢索候選 → 解說比對 → 鏈式調度
  → ③ 依計畫執行，每步配對驗證
  → ④ 任務結束解耦清理
```

**關鍵紀律**：沒有驗證設計的開發步驟不算完整計畫。每一步都要同時回答
「做什麼（dev）」與「怎麼證明做對了（verify）」。

## 能力介面（依可用性擇一）

### 介面 A：MCP 工具（優先）
若當前環境已掛載 `tool-calling` MCP server，直接使用以下工具：

| MCP 工具 | 用途 |
|---------|------|
| `search_tools` | 融合檢索工具庫（含誠實訊號與 LLM rerank） |
| `explain_tool` | **影片式四面向解說**：定位與痛點／安裝與用法／適用與限制／競品比較 |
| `list_tools` / `get_tool_detail` | 瀏覽分類與工具原始詳情 |
| `plan_tool_chain` | 長任務 → 多工具鏈 **＋每步驗證設計**（dev+verify 雙軌） |
| `clarify_requirement` | 低置信時產生白話釐清問題 |
| `plan_ingestion` | 素材 → 知識庫擷取管線規劃 |
| `find_skill` / `install_skill` | 搜尋與安裝 Agent Skills |
| `run_tool_async` 系列 | 非同步執行與 Job 管理 |

### 介面 B：CLI（無 MCP 時的後備）
設定環境變數 `TOOL_CALLING_HOME` 指向 Tool-Calling 倉庫根目錄後：

```bash
node "$TOOL_CALLING_HOME/cli.js" search "<需求>"       # 三層檢索
node "$TOOL_CALLING_HOME/cli.js" explain <tool-id>     # 影片式四面向解說
node "$TOOL_CALLING_HOME/cli.js" plan "<長任務>"       # 雙軌規劃（每步附驗證＋協作訊號）
node "$TOOL_CALLING_HOME/cli.js" plan "<目標>" --steps="步驟一|步驟二" --json  # agent 自行拆步（建議）
node "$TOOL_CALLING_HOME/cli.js" interview "<需求>"    # 白話互動問答
node "$TOOL_CALLING_HOME/cli.js" compare "<需求>"      # 五維度競品矩陣
node "$TOOL_CALLING_HOME/cli.js" verify-environment <id>  # 沙盒環境預檢
```

## 六階段 SOP

1. **模糊需求白話釐清**：禁止盲目猜測。關鍵問題（開發語言、真實用途、動態畫面與防護）
   先用直覺情境提問釐清；或呼叫 `clarify_requirement` / `cli.js interview`。
2. **擬定開發＋驗證雙軌計畫**：這是新的第一步，先於工具調度。**由你（agent）先拆步**，
   一步只放一個關注點（框架骨架／登入／資料庫／金流／E2E 測試各自一步），再以
   `plan_tool_chain`（`steps` 陣列）或 `cli.js plan --steps="步驟一|步驟二" --json` 規劃。
   系統的標點切分只是後備：它不在「、／與」切，整段丟進去常會把多個關注點擠成一步。
   **每步寫成「動作＋對象＋技術名」**：寫「用 Playwright 寫 Next.js 的 E2E 測試」，不要寫
   「用瀏覽器自動化撰寫 E2E 測試」。技術還沒選定時先寫關注點，把回傳結果當候選清單。
   每步回傳首選工具、備選、Input/Output，以及**驗證方法／檢查／通過條件／反向檢查**。
3. **依協作訊號選工具（選工具的依據）**：

   **先記住：信心訊號不能代替判斷，每一步都要覆核，不只低信心的步驟。**
   2026-12-23 用 6 個真實專案、28 步實測（見 `docs/field-test-2026-12-23.md`）：
   庫裡有合適工具的 20 步中，首選正確只有 8 步（40%）；系統判「採用」的步驟只有 45% 首選真的合適；
   判「無匹配」的步驟裡也有正解排第一。照下面三問覆核後，選對 17 步（85%，樣本內測試，數字偏樂觀）。
   每步與 `search_tools` 回應都附 `calibration`：該信心區間在評測集與真實專案的實測正確率。
   兩者常差很多（信心 ≥ 0.35：評測集 82%、真實專案 5／14，另有 7 個庫缺步驟也落在此區），以真實專案的數字為準：
   **在真實專案上，信心高低幾乎不代表首選對不對，也不代表庫裡有沒有。**

   **每步覆核三問**（看 `search_tools` 回傳的 `description`、`useCase`、`negativeConstraints`、`matchedSubTools`）：
   1. **它做的事就是這步要做的事嗎？** 讀說明判斷，不要看名稱或分數就採用。
      實例：directus 是無頭 CMS，不是 React UI 元件；excel-to-html 是把 Excel 轉 HTML，方向相反；
      rapid-mlx 是 Apple 本機推理引擎，不是在伺服器上呼叫 LLM 的框架。
   2. **禁用場景或技術棧衝突嗎？** 實例：open-saas 是整套 Wasp 範本，不能塞進既有的 Next.js 專案。
   3. **是集合工具嗎？** 集合（`subToolCount > 0`）要看 `matchedSubTools`，採用的是集合內**具名的技能**
      （例：claude-skills 的「Stripe Integration Expert」），不是整個集合。
      `plan_tool_chain` 不回傳子技能，請對該步再呼叫一次 `search_tools` 取得。

   再逐項處理回應的 `agentChecklist`：
   - `needsDecomposition`：該步混了多個關注點 → 依 `suggestedSubSteps` 拆開後重新規劃。
   - `registryGap`（`decision = no-match`）：**不等於庫裡沒有**——先用三問看前 3 名，有合適的就用。
     都不合適，再補技術棧／動作／對象重寫該步再查（最多兩次）；仍無就改用該領域一般套件或官方 SDK，
     **不要硬套候選**，並向使用者說明這步沒有現成工具。工具庫以 AI 工具與 Agent Skill 為主，不是通用套件目錄。
   - `lowConfidence`（信心 < 30%）：對 `candidates` 逐一 `explain_tool`，先用 `whenNotToUse`
     淘汰，再從剩下的選；正確答案常在前 3 名。
   - **跨步沿用**：後面的步驟若能由前面已選的工具涵蓋，就沿用，不要每步各找一個工具
     （例：多 agent 框架本身就支援 function calling，「呼叫訂單 API」那步不必另外找工具）。
   - `crossStepIssues`：同一工具被多步選為首選 → 確認它真的涵蓋，否則改採備選。
   - `constraintHits`：首選工具的禁用場景與任務內容可能衝突 → 核對後再決定。
   - `needsAdaptation`（該步非現成可用）：每個候選附 `adaptation`——`verdict` 為
     `adaptable`（授權允許修改——只是前提，**不代表改了就能用**）／`reference-only`（無授權檔，只能參考思路，不可複製程式碼）／
     `check-license`（授權需人工確認）；另附授權義務（GPL／AGPL 會要求開源）與維護狀態（封存、長期未更新）。
     要採用可改造候選，先回答 `adaptation.questions`：缺口在邊緣還是違反核心設計、選哪種改造方式
     （設定擴充／組合補缺／參考實作／fork 改碼）與改動規模、成本是否低於一般套件——不低就不要改。
   對最後選定的工具用 `explain_tool` / `cli.js explain` 向使用者講清楚
   「是什麼、為什麼選它、何時不要用」，而不是直接丟原始欄位。
4. **彈性協同執行**：工具可作為 npm/pip 相依、獨立 CLI、Docker 或 MCP 服務運作；
   執行前先 `verify-environment` 預檢 Node/Python/Docker。
5. **逐步驗證**：`verify` 是驗證**方向**（`executable: false`），不是命令——系統不知道
   目標專案的測試框架與路徑。各欄位怎麼用：
   - `passCriteria`：依步驟類型（`kind`：e2e、db、deploy、payment、crawl、eval…）給的「做對了會看到什麼」。
     `kind` 為 `null` 時是依產出格式推導的通用條件，請依這步的實際目標補具體化。
   - `concretize`：內含一個範例指令，**只是範例**；改寫成目標專案實際能跑的檢查。
   - `failureModes`：取自工具的禁用場景，執行時要確認沒有踩到。
   - `check`：下一步能直接使用本步產出，不需要手動修補。

   **可執行檢查的標準**：一個指令或請求、有明確的通過／失敗訊號（結束碼、HTTP 狀態、筆數），
   別人照著跑會得到同樣結果。「看起來正常」「應該可以」不算驗證。例：

   | 步驟 | 可執行檢查 |
   |---|---|
   | 資料庫 migration | `npx prisma migrate status` 顯示無待套用項，再用一句 SELECT 查回剛寫入的資料 |
   | E2E 測試 | `npx playwright test` 0 失敗，且至少一條測試走完登入→主要操作 |
   | Stripe webhook | `stripe trigger checkout.session.completed` 後 webhook 回 200，資料庫訂閱狀態變更 |
   | 部署 | `curl -fsS -o /dev/null -w "%{http_code}" <網址>` 回 200，頁面顯示本次提交 SHA |
   | 爬取 | 對一個已知網址跑一次，抽查 3 筆欄位與網頁顯示一致 |
   | RAG 評測 | 固定評測集跑出分數並存檔，改動後分數不低於基準 |

   每步完成就執行，**向使用者回報實際執行的指令與結果**（含失敗）；驗證失敗不要進下一步。
6. **任務結束自動解耦**：若目標專案不需永久保留工具，執行 `cli.js cleanup <tool-id>`，
   保持目標代碼庫零冗餘依賴。

## 工具解說模板（四面向，三端一致）

CLI `explain`、MCP `explain_tool`、Web 工具卡的「解說」按鈕共用 `core/explain.js`，
輸出固定四面向：
1. **定位與痛點**：一句話定位（是什麼）＋它解決什麼問題。
2. **安裝與用法**：安裝指令、本系統調用方式、能力與觸發詞。
3. **適用與限制**：優勢（`advantages`）、禁用場景（`negativeConstraints`），以及授權與維護（`boundaries.repo`：
   授權義務、是否封存或長期未更新；`search_tools` 結果也帶同一份 `repo`）。
4. **競品比較**：同分類、按星數排序的相近工具（最多三筆）。

> 顯示層優先繁體譯文（`*_zh`），但不覆寫原文欄位——原文同時是檢索索引與 rerank 內容。
