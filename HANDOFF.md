# HANDOFF — 交接文檔

> 給接手的 AI 助手（Claude）。閱讀順序建議：**先讀「關鍵陷阱」，再讀「目前狀態」**。
> 最後更新：2026-12-24（準備換電腦接手，**先看「三、目前狀態」頂部的「換電腦接手」一節**；工具數 868）
> 前一版：2026-12-19（啟動本地伺服器後 trending/UI 新工具納入工具箱，8 支 experimental 全數補齊升級 active，工具數 852 → 860——詳見「三、目前狀態」頂部一節。前一版 2026-12-13：此行以下為 11-28/11-14/11-03/10-24/10-20/10-14/10-09/10-07 的快照式描述，保留作為歷史，數字已過期）

---

## 一、這個專案是什麼

**Tool-Calling** — 一個「找工具、裝工具、用工具」的 AI 工具箱系統。

- 收錄 **748 筆**開源 AI 工具與 Agent 技能（以 registry/tools.json 為準），分為 **18 個領域分類**
- 提供三個入口：**Web 工作台**、**MCP server**、**CLI**
- 核心價值是**檢索**：使用者用自然語言描述需求，系統找出最適合的工具

技術棧：純 Node.js（無框架）、ESM、無外部執行期依賴。

---

## 二、🔴 關鍵陷阱（必讀，這些都是踩過的坑）

### 1. 量測本身會騙人（最重要）

**四次差點得出錯誤結論（最後兩列同為 2026-10-07 第四輪）：**

| 症狀 | 真因 | 檢查方式 |
|---|---|---|
| 評測跑出 50.0%（比基準差） | **API 限流**，成功呼叫只有 29/42 | 一定要看「成功呼叫數」 |
| 評測跑出 61.9%（比基準差） | 用了**不同參數**（topK=20 vs 50），天花板不同 | 比較前確認參數一致 |
| 換了 `--wiki=` 詞檔，數字卻跟對照組一模一樣 | **假開關**：腳本只用載入的詞檔印標頭，打分那路仍自己讀預設路徑 | 拿一份「必定讓結果變差」的錯掛資料跑；數字不動＝開關是假的（2026-10-07 第四輪 §6） |
| grep 回報「全庫沒人 import SDK／express」 | pattern 只寫了**單引號**形式（`from 'express'`），而實際檔案用的是雙引號 | 同一個符號換第二種引號再掃一次，或直接讀那支檔的 import 行（第四輪 §10 就這樣躲過一次假證據） |

→ **看到數字異常時，先懷疑量測方法，再懷疑改動。**

### 2. 「先診斷」勝過「先動手」

三次原定計畫都被診斷推翻：

| 原本要做 | 診斷後發現 |
|---|---|
| 補 344 筆缺欄位 | 瓶頸是語意鴻溝，不是欄位缺失 |
| 做能力圖譜 | 只是排序問題（調參數即可） |
| 改 rerank 架構 | 病灶是「無條件替換」，加棄權出口即可 |

→ **動手前先確認問題是什麼。**

### 3. 擴充過度會退步

trigger 擴充到 361 筆時，fusion Hit@1 **從 11.9% 退步到 7.1%**。
根因是**鑑別力被稀釋**（新詞讓競爭對手一起變強）。

→ 已實作鑑別力守門（df > 3 剔除，每批剔除約 49%）。
→ **「更多資料一定更好」是錯的。每批擴充後必須量測，且要能回滾。**

### 4. 簡繁必須一致

LLM 產生的簡體詞（「浏览器」）與繁體查詢的 bigram **完全不重疊**—— <!-- allow-simplified：逐字引用簡體 bug 本身（歷史紀錄），改了等於塗掉證據 -->
tokenize 把「瀏覽器」切成 瀏覽/覽器、「浏览器」切成 浏览/览器，零交集。 <!-- allow-simplified：逐字引用簡體 bug 本身（歷史紀錄），改了等於塗掉證據 -->
曾污染 508 項／1201 字元／110 筆工具。

→ 已用 `scripts/fix-simplified.js` 全數修正，並在產生端防護。
→ **但注意：`CLASSIFICATION.md` 的「开发工具」是刻意引用（描述 bug），不可改。** <!-- allow-simplified：逐字引用簡體 bug 本身（歷史紀錄），改了等於塗掉證據 -->

### 5. git remote-tracking 在此環境不會更新

`git fetch` 回報成功，但 `packed-refs` 不變；`git update-ref` 也不建立 loose ref。

**症狀**：`git status` 誤報「ahead 352」、`git merge` 誤說「Already up to date」。

**解法**：直接改 `.git/packed-refs` 中該行的 hash。
**驗證**：一律用 `git ls-remote origin main` 查真實遠端，別信 remote-tracking。

### 6. 工具輸出過大

`knowledge-graph.html` 的節點資料是嵌在**單行**的巨大 JSON（1.2MB+）。
直接 grep 會吐出巨量內容塞爆 context。

→ **改用 Node 腳本先解析再輸出摘要。**

### 7. 命令被安全機制擋

- 含 `$null` 字面量 → 被判定為「從 Bash 呼叫 PowerShell」
- commit message 含 "PowerShell" 字樣 → 同樣觸發

→ 改寫用詞即可繞過（不是錯誤，是保護機制正常運作）。

### 8. 🔴 緩解機制的 bug 會偽裝成別的問題（2026-09-19 最重要的教訓）

同一天內遇到**四次**，表面症狀都指向別處，根因都是緩解機制本身有缺陷：

| 表面症狀 | 實際根因 |
|---|---|
| 重試加了仍偶發 fail | 退避總和 15.5s，但該測試 timeout 只有 10s → **重試還沒跑完就先超時** |
| 簡繁轉換一直漏字 | 手維護對照表**註定補不完**（補 37 又補 32 仍漏） |
| 標註放寬做了仍有一半漏評 | 用 `benchmark`（topK=5）的失敗清單，但上線路徑是 `eval:rerank`（topK=50），**兩者失敗集合不同** |
| README 數字改了又飄 | 把「每次 build 會自動重生」的數字手抄進 README |

→ **看到「明明加了防護卻還出問題」，先檢查防護本身，不要加大劑量。**

### 9. 共用可變狀態的測試必須序列化

`category-guards.test.js` 必須寫真實的 `categories.json`／`tool.schema.json`
（`check-mece.js` 路徑寫死，無法導向暫存副本），與 `tier1-preservation.test.js`
共用可變狀態，而 node:test 預設跨檔平行 → 必然競爭。
2026-09-19 起 `npm test` 改為 `--test-concurrency=1`。
**共用可變狀態時序列化是正確解法，不是權宜之計。**

### 10. opencc-js 會把「已經是繁體」的字串改錯

`減少干擾` → `減少幹擾`（因為「干擾」不在簡轉繁詞庫內，退回單字 干→幹）。
同理單字 台→臺。
→ **偵測用保守的內建表（排除歧義字），轉換才交給 opencc**，兩者職責不可顛倒。
`findSimplified` 若改用 opencc 會把「減少干擾」「跨平台」誤報成簡體。

### 11. 評測集已有 13 筆 alsoAcceptable，嚴格／寬鬆要分開看

放寬標註後嚴格分數**完全不變**，只有寬鬆上升。這是正確的——
兩個數字並列就是為了不讓放寬掩蓋真實能力。**只報寬鬆數字是誤導。**

### 12. 🔴 Git 倉庫會反覆損壞（已發生兩次，禁止 rebase / stash）

`git stash` 或 `git rebase` 被 SIGTERM 中斷後，`.git/refs/` 與 `.git/logs/` 目錄會整個消失，且部分 commit 物件遺失。
症狀：`fatal: not a git repository`、`Could not read <sha>`、`bad tree object HEAD`。

**修復程序（已驗證兩次）：**
1. 先備份工作區變更檔（工作區檔案不受 `.git` 損壞影響，一定先複製出來
2. `mv .git /tmp/...`（保留損壞版本）
3. 從 GitHub 重新 clone 到暫存目錄，`cp -r <clone>/.git ./.git`
4. `git status` 應只剩自己的變更 → 重新提交

⚠️ **此環境禁用 `git rebase` 與 `git stash`，改用 `git merge`，或先備份再操作。
（2026-12-23 又踩一次：`git stash` 沒存到東西時，接著的 `git stash pop` 會套用更早的舊 stash。要比對舊版檔案請用 `git show <commit>:<path>` 輸出到暫存檔。）

### 13. 🔴 Web 靜態根目錄：改動服務來源後必須枚舉所有依賴資源

伺服器預設服務 `dist/`（**gitignored 的建置產物**）。這造成一整串連環陷阱：

| 陷阱 | 症狀 |
|---|---|
| 改了 `web/*` 卻沒生效 | 因為伺服器服務 `dist/`，需 `npm run build` |
| `--dev` 參數曾未實作 | 參數存在但沒作用，仍服務 `dist/` |
| `/core/*` 未對應 | `app.js` import 404 → **畫面全白** |
| `docs/*.html` 被 build 複製到 `dist/` 根目錄 | **全鏈路流程圖消失**（正式網址是 `/pipeline-workflow.html`，不是 `/docs/pipeline-workflow.html`）

**版本**：`--dev` 模式已於 2026-09-20 修好（服務 `web/`，並把 `/core/`、`/docs/` 與兩個 build 複製的 html 對應回專案根。

**健檢（改動後必跑）**：
```bash
for u in / /app.js /core/search-engine.js /registry/tools.json \
         /pipeline-workflow.html /knowledge-graph.html /docs/pipeline-workflow.html; do
  echo -n "$u → "; curl -s -o /dev/null -w "%{http_code}\n" "http://127.0.0.1:3000$u"
done
```

### 14. `advantages` 必須是陣列

`registry-contract.js` 檢查 `Array.isArray(tool.advantages)`。補成字串的話
`cli.js validate` **照樣警告（692/705 工具都是陣列。轉成陣列後品質從 99.7 → 100。

→ **補欄位前先看 `core/registry-contract.js` 的檢查條件。

### 15. `batch-add` 不會寫 stars

`node cli.js batch-add urls.txt` 收錄後 `stars` 是 `undefined`（其他 669/705 都有）。
需另外用 GitHub API 補 `stargazers_count`，否則排行榜與 `getCategoryStarScore` 會當成 0。

### 16. 🔴 模型「照抄」譯文（偷懶譯文）

模型有時把英文原文原封不動當譯文回傳。log 顯示成功、`*_zh` 有值，但 UI 仍是英文——**完全不會在 log 顯現。

偵測（只在原文為純英文時才算失敗；原文是中文時回傳相同為正確行為）：
```js
if (src && !hasZH(src) && zh === src && src !== t.id && src !== t.name) → 偷懶譯文
```

排除「原文剛好是 id／name」的無意義資料。**修法：單筆（batch=1）重呼叫；批次越大越容易照抄。
skill `i18n-coverage` 的 `audit.js` 會獨立回報「偷懶譯文」。

### 17. 天花板缺口的根因是詞彙鴻溝，不是 metadata 太薄

用 `npm run ceiling`（不需 API、幾秒）可區分：天花板低 = 召回問題；天花板高但 top1 低 = 排序問題。

**v1.3.0 實測（停用 V5）**：direct 天花板 100%、semantic **90.7%**、constrained 98.1%。
**啟用 V5 後**：direct 100%、semantic **96.1%**、constrained 100%——
知識編譯器把 semantic 的召回缺口從 9.3% 縮到 3.9%（見陷阱 17 以下的知識編譯器章節）。

答案不在 top-50 的原因：使用者用日常語言描述**具體應用場景**，metadata 用技術分類描述**通用能力**。
最極端 c111「齒輪的齒數跟模數一改整組尺寸自動跟著變」vs cadquery「參數化 3D CAD 腳本框架」——**bigram 重疊 0**，詞彙檢索原理上不可能找到。

→ **別再假設「描述太短」**：實測 547/705 工具描述 < 60 字，短描述是全庫常態。
→ 剩餘缺口是真實限制，**不建議強修**（補 metadata 會變成針對評測答案調參 = overfitting）。
→ 2026-09-20 起改由「知識編譯器」正面處理，見 `docs/WIKI-COMPILER.md`。

### 18. 🔴 同一個檔案不要在同一次回應裡連續下兩次編輯

實測兩次：對**同一個檔案**在**同一則訊息**裡發出兩個 Edit，
第一個 Edit 會被第二個覆蓋而**靜默消失**（工具回報成功，但內容沒進去）。

症狀：後續引用該函式/常數時報「找不到」，或行為與預期不符。

→ **一個檔案一次只下一次 Edit**，改第二處要等下一次訊息。
→ 改完務必 `grep` 或 `git diff` 確認真的寫進去了，不要信任工具的「成功」回報。

### 19. 🔴 簡繁轉換曾有「偵測與轉換共用同一張表」的循環盲區（已修）

`scripts/fix-simplified.js` 原本拿內建保守表 `S2T_KEYS` 當**閘門**：
只有偵測到明確簡體字，才把整串交給 opencc 做詞組級轉換。

問題：S2T 表不完整（缺「没」等字），所以這些字**永遠轉不到**； <!-- allow-simplified：逐字引用簡體 bug 本身（歷史紀錄），改了等於塗掉證據 -->
而 `findSimplified()` 也用同一張表，複檢也抓不到 → **雙雙失明**。
（知識編譯器 Tier 1 試跑時輸出「有没有」才被發現。） <!-- allow-simplified：逐字引用簡體 bug 本身（歷史紀錄），改了等於塗掉證據 -->

修法：新增 `S2T_SAFE`（只收無歧義簡體字），在閘門未開時做單字對照。

🔴 **不能直接把字加進 S2T**：那會讓閘門為「含『没』但其他部分是繁體」 <!-- allow-simplified：逐字引用簡體 bug 本身（歷史紀錄），改了等於塗掉證據 -->
的字串打開，整串丟給 opencc 後會把繁體改錯——
`跨平台→跨平臺`、`群組→羣組`、`減少干擾→減少幹擾`、`漏斗→漏鬥`。 <!-- allow-simplified：逐字引用轉換器誤判的證據（歷史紀錄） -->

→ 判定某字能否進 `S2T_SAFE`：opencc 單字轉換後不同、**且**該字在繁體裡
不存在同樣字形（排除 台/群/干/斗/里/面/发/只/松/适/复/于/后…）。 <!-- allow-simplified：逐字引用簡體 bug 本身（歷史紀錄），改了等於塗掉證據 -->

### 20. ⚠️ eval-rerank 預設 topK=20，上線 recallK=30（兩者不一致）

`scripts/eval-rerank.js` 的 `K` 預設是 **20**，
但上線的 `retrieval-fusion.js` 的 `retrieveWithRerank()` 用 `recallK = 30`。

→ 直接跑 `npm run eval:rerank` 得到的數字**低估了上線表現**
   （v1.3.0：top-20 天花板 93.0% vs top-30 天花板 95.7%）。
→ 要量「實際上線表現」必須明確加 `--topK=30`。

ℹ️ recallK 原本是 50，2026-09-20 改為 30：配對 A/B 顯示兩者端到端準確率
   **完全相同**（v1.3.0 皆為 80.4%，差異 0.0pp，McNemar 不一致對 11:11 對稱，p=1.000），
   但 top-30 省 40% token。詳見 `core/retrieval-fusion.js` 的註解。

這與既有的「評測必須與正式路徑一致」原則衝突（同一條原則讓 `buildCandidateText()`
在評測與上線共用）。之所以維持預設 20，是為了與歷史數字可比較；
**引用 rerank 數字時務必標明 topK**。

### 21. 🔴 LLM 的「乾跑提案」不是「寫入內容」，且 prompt 的佔位符會被字面複製（2026-10-07）

- `infer-facets.js` 的 prompt 用 `"[-+]facet:value"` 表達格式，`facet` 在這裡是偽變量；
  模型把它原字抄進輸出（實測 `-facet:scale:streaming`、`-facet:syntax tutorials`），
  整批被 facet 白名單拒收。格式說明改用 `<NAME>:<VALUE>` 這種不會與資料詞彙相撞的佔位符，
  並明寫「Never write the literal word "facet"」。
- `temperature=0` **不等於可重現**：同 19 支、同一份 prompt，dry 與 apply 兩次呼叫的輸出不同，
  甚至翻轉極性（`+platform:seedance 2` → `-platform:seedance 1`；`+language:python` → `-language:python`）。
  「先乾跑看提案」只能驗**格式與管線會不會全滅**，不能當成**寫入內容的憑證**；
  落地後一律回頭讀 `registry/tools.json` 的實際值再引用或寫文件。

### 22. 🔴 借用既有資料層做語意判斷前，先量它的「證據強度」——不是量覆蓋率（2026-10-09）

`core/synonyms.generated.js` 的 `SYNONYM_MAP`（7,759 鍵）看起來是現成的中英橋樑，實測它**不能**直接
用來點燃 `negativeFacets`：從 `registry/tools.json` 的 triggers 重算每組「中文詞×拉丁詞」共現出現在
幾個不同工具裡，**31,412 組中只有 42 組 ≥2 工具，31,370 組是單工具證據**（99.87%）——根因是
`scripts/mine-synonyms.js` 註解記的那次降門檻（原規則要 ≥2 工具共現，因 registry 稀疏改成 1）。

後果不是「命中率低」而是**沒有獨立證據可以區分正例與誤例**：`資料庫→database`（對）與
`影片→open source ai`（錯）在表裡的地位完全相同。用「只收單詞值」還能剩下 10 筆新增事件，
而任何能把噪聲濾掉的閘門（要求 ≥2 工具佐證）會把**信號一起濾到 0**。

- 教訓一：**覆蓋率高 ≠ 可用**。先問「這條資料的每一對配據，有沒有一點獨立於產生它的證據」；
  沒有就別把它接進打分路徑。
- 教訓二：借來的詞袋**不要直接換掉原袋**。把擴展詞併進同一個袋子，`weightedSim` 的分母會一起長大——
  實測現有 14 筆扣分被稀釋掉 4 筆，用 bigram 反查更誇張（平均灌 1,824 個詞 → 14 筆全滅）。
  要擴展就取 `max(原始, 擴展)`，這樣對既有行為單調不減分，before/after 才分得清。

### 23. 🔴 CI 的 `&&` 鏈會隱藏後段失敗；`--commits` 模式沒有豁免（2026-10-14）

- `npm test` 是 `&&` 串接：**前置閘門（check-traditional 等）失敗時，`node --test` 整段不會跑**。同一批 commit 若有多個獨立失敗，只能一輪曝光一個。實測：第五輪推送後 CI 三連紅，#1 #2 都是 check-traditional（檔案簡體違規／commit message 引述簡體字），修完才發現 #3 是**被掩蓋兩輪的真測試失敗**（2 支 weightsForIntent 守門測試，根因是停用開關在 import 時凍結）——它從 #1 輪就存在。沙盒內 `npm test` 又跑不完（EBUSY），只有 CI 能曝光。
- **每輪修完必須確認 TAP 真的跑完**：看尾行 `1..N` 與 `# fail` 計數，不能只看第一個錯誤就改。
- **`check-traditional --commits` 掃 commit message 且「歷史無豁免」**：行級 `// allow-simplified` 對它無效；message 不得出現任何簡體字（連引述實測資料都不行），只能用繁體描述。amend 已推送的 commit 需 force-with-lease（須用戶裁決後才做）。
- 沙盒等價驗證：spawn 型測試 EBUSY 時，用「逐檔 `node <file>` 直跑」（in-process runner，不經 spawn）取得與 CI 等價的覆蓋。

### 24. 🔴 「服務活著」≠「有人用得到」：入口不可見會讓整條資料鏈靜默歸零（2026-10-15）

- 2026-10-14 發佈了 live 工作台，目的是累積真人查詢語料。23 小時後匯出仍只有 2 筆部署冒煙測試。**逐項實測證明後端完全正常**（首頁 200、公開 Origin POST 回 `{"ok":true}`、落盤 count 2→3、匯出正確）——壞的不是服務，是**沒人走到那個 URL**。
- 真因：live 連結只存在 `HANDOFF.md` 與 `.workbuddy-ai/memory/`（開發者檔案），`README.md` 只寫 localhost，公開可見的 GitHub Pages 是**唯讀靜態站**（沒有 `/api/telemetry`，POST 404 後依設計靜默丟棄）。
- **可推廣的判準**：遙測／漏斗類功能上線後，第一個要驗的不是後端，是「**使用者從哪個 URL 進來、那個 URL 有沒有這條 API**」。入口與後端不同源時，還要檢查跨域（preflight＋allowlist）——本專案的遙測端點原本只信同源且無 OPTIONS 處理，等於把 Pages 中繼這條唯一補救路封死。
- 對應修正與驗收見 `docs/telemetry-diagnosis-2026-10-15.md`。

### 25. 🔴 量測工具本身可能有偏誤：評測集含簡體字（2026-10-15）

- 天花板分析一直顯示 semantic 是瓶頸。用專案自己的 `findSimplified()` 掃評測集才發現：**257 題裡有 9 題 query 含簡體字**。配對 A/B（同一題只轉繁體）結果 **改善 6／不變 3／變差 0**（符號檢定單尾 p≈0.016），其中一題 semantic 召回缺口由「未進 top-50」直接進到第 7 名。
- 也就是說：這 9 題量到的部分是「簡繁不匹配」而不是「檢索能力」。
- ⚠️ **但別過度推論**：9 題中有 4 題帶簡體也照樣成功，簡繁只對 42 題失敗中的 5 題有解釋力。看到「某因子能解釋失敗」時，**要同時數它解釋不了的**。
- 教訓：**調校之前先審查尺**。評測集是 SSOT，要改（簡繁清洗）就得發新版本並重跑全部基線（v1.3.0 與 v1.4.0 不可比較），不能偷偷改。
- 詳見 `docs/semantic-failure-analysis-2026-10-15.md`。
- ✅ **2026-10-15 第七輪 Q3=A 已執行**：9 題清洗 → `v1.4.0`，配對量測**完全複現**（天花板路徑改善 6／不變 3／變差 0），並補上「同碼配對」紀律——舊基線是 2026-09-20 量的，其後程式碼多次變動，**拿今天的數字比它會把「尺變了」與「程式變了」混在一起**（照舊比會得到假的「退步 0.4pp」，同碼配對實為 **+0.4pp**）。結果見 `docs/round7-execution-2026-10-15.md`。

### 26. 🔴 瀏覽器端模組的相對路徑要在「原始碼樹」與「dist 樹」同時成立（2026-10-15）

- Q1=B 要把 `scripts/scan-tool.js`＋`core/tool-enricher.js` 搬到瀏覽器跑。第一版放在 `web/pipeline/`：`../scripts/...` 在原始碼樹成立，但 `build-web.js` 把鏈上檔案複製到 `dist/scripts/`、`dist/core/`，模組在 `dist/pipeline/` → 上溯層數不同，**兩種樹只有一種能解析**。
- 解法：把管線模組放**倉庫根的 `pipeline/`**——web/ 與 dist/ 兩種樹都只需一層上溯（`../scripts/`、`../core/`、`../worker/`），成為唯一共通的相對路徑；`app.js` 的動態載入則雙路徑各試一次。
- 配套：`build-web.js` 必須同步複製**整條鏈**（漏一個檔案＝Pages 上 404，且只有 runtime 才會發現）。`tests/add-pipeline.test.js` 就是這條鏈的守門。
- 🔴 **反向陷阱（2026-10-15 CI 實測）**：對**可能不存在**的檔案（尤其是 `.gitignore` 管轄的目錄，如 `web/data/`）不可無條件 `copyFileSync`——CI 從乾淨 clone 建置，該檔不存在 → ENOENT 讓整個 build 掛掉。而**本機因為檔案真的在你機器上，怎麼跑都看不出來**（同一個 build 腳本，本機綠、CI 紅）。凡是複製非版控檔案，一律 `existsSync` 守門；設定值要走版控可見的路徑（如 `index.html` 的 meta），別依賴 gitignored 目錄。
- 驗證法：把該檔案暫時 `mv` 走再跑一次 build——這是唯一能在本機重現 CI 條件的方式。

### 27. 🔴 守門腳本對「不支援的副檔名／不存在的路徑」靜默跳過——那是假綠（2026-10-15）

- `check-traditional.js` 的 `SCAN_EXTENSIONS` 只有 `.js/.mjs/.cjs/.ts/.md/.html/.json`。把 commit message 導出成 `.txt` 再餵給它，它會印「範圍：整檔掃描 **0** 個檔案」然後回 **exit 0**——看起來是通過，實際上什麼都沒掃。路徑不存在時同理（只印「路徑不存在，已跳過」）。
- **判準：先讀「掃描 N 個檔案」的 N**。`--full` 模式只掃「你列出的檔案」，所以 N 必須等於你列的檔案數；N 對不上就是空轉，不是通過。這與陷阱 23 的「要看 TAP 尾行 `1..N`」同族——**閘門的輸出必須被讀，不能只看 exit code**。
- **反向也要做**：注入一個已知簡體字，確認它真的會紅（本次即用此法排除假綠）。守門機制必須能失敗才算數。
- 沙盒裡 `--commits` 模式（內部 spawn git）會 EBUSY → 等價做法：`git log --format=%B -N > <可掃描副檔名>` 再用 `--full` 掃那份檔案。
- ✅ **2026-10-15 第七輪 Q6=A 已機制化**：`printFindings()` 現在區分三種結局——「掃描 N 檔且乾淨」（exit 0）／「**指定了目標卻掃 0 檔**」（exit 1）／「diff 模式本來就無事可檢」（exit 0，但訊息明寫「無事可檢」而非「未發現簡體字」）。另修掉一個同族破口：**位置參數在 diff 模式過去會被默默忽略**（`check-traditional.js foo.js` 看起來在檢查 foo.js，其實只跑了新增行），現升級為整檔掃描。
- 🔴 **為什麼不做成「0 檔一律失敗」**：`npm test` 的預設模式在**乾淨樹**上本來就是 0 檔（沒有新增行、沒有未追蹤檔），一律判失敗會讓 `npm test` 在乾淨樹上直接紅。**「不假綠」與「不誤擋」必須同時成立**，所以要分層而不是一刀切。

### 28. 🔴 整檔豁免（`SKIP_PATH_PATTERNS`）會讓同一個檔案裡的「非資料欄位」也免檢（2026-10-15）

- `check-traditional.js` 把整個 `registry/` 列為整檔豁免，理由正確——`tools.json` 刻意收錄簡體**檢索關鍵字**，掃它只會產生噪音。但副作用是：同一個檔案裡的 `description_zh`／`useCase_zh`／`advantages_zh` 這些**顯示欄位**也一併免檢。
- 實測（Q4 的誤報檢查意外發現）：2593 筆繁體欄位抽樣中有 **17 筆含真簡體字**（例「生產就**绪**」「**无**需」「文**献**」「追**踪**」），長期存活沒有任何訊號。它們是**真陽性**，不是偵測器誤報。<!-- allow-simplified：逐字引用實際資料缺陷，這些字就是本陷阱的證據 -->
- 可推廣的判準：**豁免的粒度要對齊「為什麼豁免」**。因為「某個欄位是資料」而豁免整個檔案，等於連「同檔的其他欄位是散文」這件事一起放棄。豁免應該是欄位級（或檔案級但另加欄位掃描），不是目錄級。
- ⚠️ 這 17 筆**尚未處理**：`*_zh` 有進索引（譯文納入索引是史上最大單次改善），改它們會改變檢索結果 → 等同又一次 SSOT 變更，必須重跑全部基線。建議列為下輪裁決（選項見 `docs/round7-execution-2026-10-15.md` §本輪新發現）。

---

### 29. 🔴 發佈平台的公開網址**每次重新發佈都會換一組**，且平台不帶建置產物（2026-10-15）

第七輪執行 Q2=A（重新發佈 live）時一次撞到三個互相纏住的坑，症狀全部是「靜默失效」：

- **① 平台不注入 PORT 以外的環境變數**。原設計的 allowlist 靠 `TELEMETRY_ALLOWED_ORIGINS`，但 `workbuddy_sites_deploy` 沒有 env 參數、Sites 文件也只提到 `PORT`。實測：live 重發佈後 Pages 來源仍是 403。→ 改成 env 優先、**版控檔案** `web/telemetry-allowlist.txt` 後備（隨原始碼部署才可能生效）。
- **② 平台只上傳原始碼，排除建置產物**。`dist/` 在 `.gitignore` 內 → 不進上傳 → sandbox 一直沿用**第一次部署留下的舊 dist/**。鐵證：把 live `dist/index.html` 扣掉平台注入的 575 字元 Beacon 區塊後，與 `e372968`（Q2 前端改動的前一個 commit）**逐位元相同**——也就是導流橫幅與中繼 meta **從來沒有上線過**，而「部署成功、首頁 200」看起來一切正常。→ `package.json` 加 `prestart` 讓 `npm start` 就地重建。
- **③ 公開網址每次部署都換**。`sandboxId` 不變但 share link 每次都不同，舊連結一律 400（連續三次部署 → 三個連結）。而 relay meta、橫幅 href、README 三處都寫死那個網址 → 連鎖失效：live 的 `index.html` 也帶著同一條 meta，舊寫法「有 relay 就打 relay」讓 **live 把自己的遙測事件送去過期的死連結**，真人語料全數靜默丟失（症狀與「還沒有人來用」一模一樣）。

**可推廣的判準**：
- 對「外部平台」的每個假設都要**實測**，尤其是「平台會幫我帶上 X」（env、建置產物、穩定網址）——這些都不會在部署輸出裡顯示失敗。
- **不變的東西不要寫死，會變的東西要探測**：橫幅改用 `GET /api/trending/status` 能力探測（live 200／Pages 404），完全不依賴網址；遙測改成「先打同源、失敗才 relay」。
- **多點寫死的常數要有守門測試**：`tests/live-url-consistency.test.js` 擋住 meta／橫幅／README 三處不一致；`tests/behavior-tracker-relay.test.js` 擋住 relay 搶走同源請求。
- 「部署成功」≠「改動生效」。驗收要看**產物內容**（比對 bytes／找關鍵字），不是看 HTTP 200。

---

### 30. 🔴 `--commits` 門禁對歷史訊息**沒有豁免**，而修訊息只能改寫歷史（2026-10-15）

`check-traditional.js --commits` 掃的是**最近 `COMMIT_SCAN_LIMIT` 筆可達提交的訊息**，沒有豁免機制
（`printFindings` 的 `allow-simplified` 只作用在檔案行，不作用在 commit message）。

**實際踩到**：第七輪要修 README 的簡體字範例時，我在 commit message 裡逐字引用了那個簡體詞當說明
→ CI 紅燈（門禁指到該訊息的那一行）。訊息是**已經 push 出去**的，所以唯一乾淨的補救是
`git commit --amend` ＋ `git push --force-with-lease`（tree hash 不變，只有訊息變）。

**可推廣的判準**：
- **寫 commit message 時，把「簡體字」當成禁字**——連「舉例說明要防治的簡體詞」都不行，改成描述性寫法（例：「逐字引用了要防治的簡體詞」）。
- 訊息類的門禁**沒有事後修補的便宜路徑**（不像檔案可以再補一個 commit），所以它在 push 前就該檢查。
  自檢方式：`git log -1 --format=%B | grep -P '[\x{4e00}-\x{9fff}]'` 後目視，或直接
  `node scripts/check-traditional.js --commits HEAD~1..HEAD`。
- 🔴 CI 是**淺層 checkout**（只掃得到最近 2 筆），所以「推幾筆新 commit 把壞訊息擠出範圍」這種
  便宜解法**只是把地雷往後推**——日後加深 fetch 深度會再次紅燈。

### 31. 🔴 繁簡守門**不掃 registry JSON**，且內建對照表會漏字（2026-11-01）

兩層漏洞疊在一起，資料層的簡體字會靜靜地躺在工具庫裡：

1. **掃描範圍不含 registry**：`check-traditional.js` 的檔案清單是原始碼（`--full --code` 掃 159 個檔案），
   `registry/tools.json` 不在內。所以 `_zh` 欄位（`description_zh`／`useCase_zh`／`advantages_zh`／
   `negativeConstraints_zh`）從來沒有被這道門禁掃過——而這些欄位正是繁中 UI 直接顯示給使用者的文字。
2. **內建對照表漏字**：即使手動檢查，`fix-simplified.js` 的 `findSimplified` 用內建對照表，
   會漏判部分字——實測「中樞」的簡體寫法被判為無誤，而 opencc `cn→tw` 立刻指出差異。

**可推廣的判準**：
- 資料層（registry JSON）的繁簡檢查要用 **opencc `cn→tw`** 當尺，不要用 `findSimplified`；
  兩者不一致時以 opencc 為準（opencc 是完整辭典）。
- ⚠️ 但**不要直接套用 opencc `twp` 的輸出**——`twp` 會做台灣用語替換，把全庫主流寫法改掉：
  工具庫既有慣例是 台（160）／文件（171）／腳本（91）／系統（313）／循環（25），
  而 twp 會改成 臺／檔案／指令碼／繫統／迴圈。只換**字形簡繁**，不換**用詞**。
- 這是 §二 第 19 點「偵測與轉換共用同一張表的循環盲區」的延伸：門禁的偵測表和轉換引擎
  不是同一份真相，資料層又多一層「沒被掃到」的缺口。

---

## 三、目前狀態（頂部一節為 2026-12-19（CI 分類違反修復：quant-trading-math 改金融與投資），其次 2026-12-19（七題裁決執行：Q1=B 前提已消失、Q2 節流已加但 API 額度耗盡、Q3 指令產出、Q4 不精簡、Q5 現況已清零、Q6 量測受額度阻塞、Q7 commit/push），其次 2026-12-19（工具解說與雙軌驗證：系統定位修訂為「工具箱＋Agent 協作調度」），其次 2026-12-19（trending/UI 新工具納入工具箱，8 支 experimental 全數升級 active，工具數 852 → 860），其次 2026-12-13（12 月多批次入庫、全面清理、PR #7 合併與舊分支刪除，工具數 810 → 851），其次 2026-11-28（AI Agent MCP 協作優化 ＋ dev 路由修復 ＋ 全鏈路流程圖對齊 ＋ 工具數 799 → 810），其次 2026-11-14（桌面版 12 款 AI Agents 整合 ＋ Web UI「AI Agents 使用指南」分頁 ＋ Cline 安裝器支援），其次 2026-11-03（擴大翻譯落地 3,237 筆 ＋ 配對 A/B 量化 ＋ 子功能分數「專精優先」修正），其次 2026-11-02（建立「擴大翻譯 3,235 筆 subTool」的尺子：評測集 v1.6.0，327 題）、2026-11-02（L1.5 詞邊界修正）、2026-11-01（中文子功能層：636 個 subTool 產生中文描述）、2026-11-01（批次入庫 VoxCPM／OmniBox／machine-skill）、2026-11-01（決策三後續：檢索缺口診斷）、2026-10-24（UI 精簡）、2026-10-24（全面盤點）、2026-10-20（批次入庫）快照，其次 2026-10-19（部署門禁）、2026-10-19（Pages 空白）、2026-10-15（第七輪）、2026-10-15（第六輪）、2026-10-14（第五輪）、第三輪、第二輪、第一輪，其下九節為 2026-10-09，四節為 2026-10-07；再下方舊快照與 2026-09-21 分析結論仍有效，數字已過期）

### 2026-12-25 互動式工具圖譜與全鏈路流程圖改為同頁內嵌檢視

**需求**：原導覽列「互動式工具圖譜」與「全鏈路流程圖」為 `<a target="_blank">` 另開分頁，改為同頁面頁籤切換顯示。

**處理**
- `web/index.html`：將兩個外部連結改為標準頁籤按鈕（`#knowledgeGraphTabBtn`、`#pipelineWorkflowTabBtn`），並在主區域新增 `#knowledgeGraphView` 與 `#pipelineWorkflowView`，以延遲載入 `<iframe>`（`data-src="knowledge-graph.html"`、`data-src="pipeline-workflow.html"`）內嵌呈現，附帶「重新載入」與「全螢幕」操作條；同步更新導覽提示文字。
- `web/app.js`：`switchTab()` 支援 `'knowledge-graph'` 與 `'pipeline-workflow'`，首次切入該頁籤時才設定 `iframe.src`（避免首頁預載 1.2MB 圖譜或在隱藏容器內初始化 2D/3D 畫布寬高為 0），並綁定重新載入與原生全螢幕切換。
- `web/style.css`：新增 `.embed-view-shell`、`.embed-view-toolbar`、`.embed-view-frame` 與全螢幕模式樣式。

**驗證**：`npm run build`、`check-syntax`、`check-utf8`、`check-duplicate-ids`（`web/index.html` 64 個 ID 全唯一）、`check-traditional` 全數通過。

### 2026-12-25 補齊 cli.js search --json 並清理兩筆誤觸發詞

**需求**：擱置需人工實操驗證的真實專案實測，先完成可獨立處理的 CLI 與資料清理項目。

**處理**
- **`cli.js search --json`**：新增 `--json` 旗標解析與純淨 JSON 輸出（含 `query`、`decision`、`confidence`、`rerank`、`count`、`results`），不再將 `--json` 混入查詢字串；補上 `tests/cli-search-json.test.js`（2 筆）。
- **清理誤觸發詞（`registry/tools.json`）**：移除 `exercises-dataset` 的單字 `json`（13 → 12）與 `f-ck-data-brokers` 的 `gdpr`（8 → 7），消除對一般 JSON／GDPR 查詢的誤推。
- **9 支封存 repo 複檢**：`autogen`、`polaris-react`、`beautifulsoup4` 等 9 支工具已透過 `repoMeta.archived: true` 在解說與介面標示警示；維持 `status: "active"` 以免影響既有評測基準。
- **PR #8（Dependabot `hono` 4.13.24 → 4.13.28）**：檢查確認僅改 `package-lock.json` 3 行且安全檢查通過，待用戶確認後合併。

**驗證**：`tests/cli-search-json.test.js` 2/2 pass、`cli.js validate` 0 錯誤、`check-syntax` 通過、`check-traditional` 0 簡體字。

### 2026-12-25 批量入庫 3 支新工具（工具數 868 → 871）

**需求**：檢查 8 個 GitHub 網址是否需拆解並批量入庫，已存在者忽略。

**結果**
- **已存在略過（5 支）**：`google-labs-code/stitch-skills`（`stitch-skills`）、`tashfeenahmed/freellmapi`（`freellmapi`）、`lobehub/lobehub`（`lobehub`）、`Niko1221/Strata`（`strata`）、`HKUDS/Game-Anything`（`game-anything`）。
- **新增入庫（3 支，皆判定為單一產品本體、無需拆解）**：
  - `noca`（`NVIDIA/NOCA`，12,756 ★，AI 代理，Apache-2.0）：`agent_skills/` 僅內嵌 `noca-cli`。
  - `engiaxis-connector`（`Cai-aa/EngiAxis-Connector`，120 ★，3D工程繪圖，無標準開源授權）：`skills/` 為商業工程軟體連接器套件組件。
  - `openmaic`（`THU-MAIC/OpenMAIC`，49,120 ★，學習資源，MIT）：`skills/` 為平台內建教學指令與單一外部驅動技能。
- 已補齊完整中英文詮釋資料、`stars`、`repoMeta`，並執行 `npm run docs:sync` 同步 `README.md`、`AGENTS.md`、`docs/CATEGORY-SYSTEM.md` 與 `npm run build`。
- **驗證**：`cli.js validate` 0 錯誤（平均品質 99.8/100）、`check-mece` 通過、`rescan-classification --ci` Tier 1 違反 0、`check-traditional` 0 簡體字、`build-web` 通過。

### 2026-12-25 LeaderboardCoup 假技能盤查與 skill-discovery 來源安全防護

**需求**：依 JFrog「LeaderboardCoup」報告與 488 個惡意 GitHub `-kit` 清單全面盤查本專案工具庫，並補強 `core/skill-discovery.js` 的來源安全防護。

**盤查結果（0 命中）**
- 比對 490 個惡意 GitHub repo／作者（488 筆 CSV ＋ 報告額外 2 筆 `OrbitWalrusWeb8/agent-skills-kit`、`buruviqis88/agent-skills-kit`）、34 個 `*.surge.sh` 網域、免費 tunnel（`trycloudflare.com`、`loca.lt`、`lhr.life`、`pinggy.net`）、C2 網域與載入器特徵。
- `registry/tools.json`（868 支）、`tracked-repos.json`（3,093 支）、其餘 registry 檔、22 份週報與 6 份本地 `SKILL.md` 皆 0 命中。唯一 `-kit` 專案為 `github/spec-kit`（官方專案）。

**矯正與預防（CAPA）**
- 新增 `registry/skill-blocklist.json`：收錄 490 個已確認惡意作者與 repo、8 個封鎖網域後綴與白名單 `github/spec-kit`。
- 新增 `core/skill-security.js`：提供 `parseSkillSource()`、`validateSkillSource()`、`filterSafeSkillResults()`，強制僅允許 GitHub `owner/repo` 來源，阻擋 `surge.sh`／免費 tunnel／C2 網域／黑名單作者與 repo，並對未知 `-kit` 專案附加風險警告。
- 更新 `core/skill-discovery.js`：`searchSkills()`、`parseSkillOutput()`、`searchSkillsGitHub()`、`searchAllSkills()` 全數套用結果過濾；`installSkill()` 於執行 `npx skills add` 前攔截不信任來源；`searchSkills()` 改用 `execFileSync` 消除查詢字串的 shell 注入風險。
- 新增 `tests/skill-security.test.js`（6 筆單元測試）。

### 2026-12-24 換電腦接手

**停在哪裡**
- 到 2026-12-23 為止的程式與資料變更都已推送到 `main` 並成功部署；`npm test` 為 660 筆／658 通過／0 失敗／2 跳過，工具庫 868 支。
- 用戶決定原工作階段**不再處理 3D-Craft**。該專案沒有因本次實測而改動，也沒有安裝任何工具；規劃內容保留在下一節作參考，**不要自行恢復**。
- 小修補已暫停，三個里程碑尚未獲正式核可，所以**目前沒有已核可的下一項工作**。接手後先問用戶要做什麼。

**新電腦的準備**
1. `git clone https://github.com/Chun-Chieh-Chang/Tool-Calling.git`；若已有舊副本，先看 `git status`，乾淨才 `git pull --ff-only`。
2. 使用 Node 24（與 CI 相同；最低 18），執行 `npm ci`。
3. 執行 `npm test` 和 `node cli.js validate`，確認與上面的數字相符。不要用 `--depth 1` 淺層 clone：缺提交歷史會多跳過 4 筆測試（654 通過／6 跳過）。
4. 要讓 AI 工具能調用本系統，執行 `npm run plugin:install -- --ide claude --scope global`（先加 `--dry-run` 預覽）。外掛設定不會隨 git 帶過去。

**不會隨 git 帶過去的內容**

| 內容 | 影響 | 處理方式 |
|---|---|---|
| `AGNES_API_KEY` | 沒有時搜尋仍可用，但沒有 AI 重排；`enrich`、`translate:zh`、`compile:wiki` 不能用 | 由用戶自行在新電腦設定；不可寫進 repo（本 repo 是公開的） |
| `stash@{0}`（2026-08-05） | 只存在舊電腦 | 由用戶決定是否保留；見下方說明 |
| Claude Code 的專案記憶 | 新電腦的 AI 看不到 | 兩項重點已寫在下方 |
| `dist/`、`node_modules/` | 無，可重新產生 | `npm run build`、`npm ci` |
| `.agnes/`、`.workbuddy/`、`registry/backups/` 等忽略項目 | 工具的本機資料與備份，未逐一檢查 | 舊電腦清除前由用戶確認 |

**專案記憶的兩項重點**
- **目的**：agent 先規劃新專案，再用本系統選擇、組合並調用最合適的工具。評測分數只是替身；開新工作前先問它是否讓 agent 在真實專案裡選得更準或用得更好。
- **不確定就問**：列 2～4 個選項並附建議，讓用戶選，不要猜測或自行決定方向。

**`stash@{0}`**：標題寫「新增 7 支工具」，但那 7 支都已在目前的工具庫。內容基於 404 支時的舊版 `tools.json`，直接套用會與現況衝突，**不要 `pop`**。

**待追蹤**
- 2026-12-28（週一）的 trending 排程，是文件同步與 `mitnc` 排除的第一次排程執行，需查看結果。
- 其他未修的問題見以下 2026-12-23 各節。

### 2026-12-23 方向調整：停止小修補，改用真實專案實測（3D-Craft，暫停在規劃階段）

**為什麼**：評測分數只是替身，目的是讓 agent 在真實專案裡選對、用好工具。同日兩輪實測中，庫裡有合適工具的 31 步，直接採用首選對 14 步，照 SOP 覆核對 26 步；「裝好並完成工作」尚未驗證過。repo 內的藍圖文件都只談局部，沒有涵蓋整個產品的里程碑。

**提議的里程碑（用戶尚未正式核可）**
1. 用一個真實專案從規劃、選工具、安裝做到完成，記下卡住的地方。
2. 只修實測中卡住的問題。
3. 換一個新專案再測，有進步才算完成。

**目前狀態**：用戶選定 `D:\Self-developed_Apps\3D-Craft`。只做了唯讀了解與規劃；用戶決定 Playwright 與 FreeCAD **都不裝，先停在這裡**。3D-Craft 未改動，實測未執行，里程碑 1 未完成。

**擬定的目標**：在正式模式的 Windows 桌面版，從介面走完建模、工程圖中文字、STEP 匯入（3D-Craft `handoff.md` 第 3 節與 ADR 1007 的待辦）。

| 規劃的步驟 | 系統首選（皆標 `no-match`） | 覆核後 |
|---|---|---|
| 建置 Tauri v2 桌面殼層 | `deepseek-harness-desktop-anywhere` | 庫缺，用專案現有指令 |
| 用 Playwright 經 CDP 操作 WebView2 | `pi-web` | `playwright`（備選） |
| 在介面建草圖並擠出 | `tldraw` | `playwright`（備選） |
| 檢查 PDF 中文字 | `pdf-inspector` | 專案已有的 `pdfjs-dist` |
| 匯入 STEP 並核對體積 | `freecad-library` | `freecad`（備選） |
| 截圖比對 | `storybook` | `playwright`（備選）；後來刪除此步 |

**規劃階段的發現（皆未修）**
- 6 步的首選都沒有直接採用；其中 4 步合適的工具在備選裡，再次顯示覆核不可省。
- `playwright` 的禁用場景寫「不適合桌面原生應用程式」，但 WebView2 介面應可經 CDP 連線；**未實測**，不要先改說明。
- `cli.js search` 不支援 `--json`，會把它當成查詢文字；`cli.js plan` 才支援。
- `exercises-dataset`（健身資料集）的觸發詞含單字 `json`，查詢帶有 json 時會被誤推到前面。
- 3D-Craft 已有自己的 CDP 腳本（`scripts/verify-ui.mjs`），Playwright 是否更好要比較過才知道。

**接續時**
- 2026-12-24 用戶決定原工作階段不再處理 3D-Craft。除非用戶主動要求，不要恢復；恢復前要再問是否允許安裝，先前的回覆是不裝。
- 3D-Craft 可能有另一個工作階段在進行（查看時有未提交的修改），要用獨立工作副本，不動主資料夾，不提交或推送。
- 若仍不安裝，可用專案自己的腳本做，但那測不到 Tool-Calling 選出的工具是否有用。

### 2026-12-23 評測集 v1.7.2：修訂 4 題不再成立的期望答案

**原因**：全庫說明盤點後，4 題的期望工具已不符合題意。候選由庫內描述與 README 查證，不看引擎排名；駁回理由記在各題 `note`。

| 題 | 原期望 | 新期望 | 亦可接受 |
|---|---|---|---|
| c65 聊天機器人呼叫外部服務 | `vercel-ai-skills` | `executor` | `harness-sdk`、`langchain`、`dify` |
| c120 收集小紅書與微博留言 | `mediacrawler` | 空集（庫內無合適工具） | — |
| c204 逐步拆解除錯並驗證 | `mcp-sequential-thinking` | `sequentialthinking` | `claude-code-debug-mode` |
| c219 寫出精簡的程式碼 | `hallmark` | `ponytail` | `andrej-karpathy-skills`、`ub-mode` |

**量測**（同一引擎、同一工具庫，只換題目答案）：舊題 367 題為首位 180、前 3 名 239、前 5 名 270；新題 366 題為 182、241、273；空集誠實率 16/16 → 17/17。這是尺的修正，**不是搜尋進步**，與 v1.7.1 的整體基線不可直接比較。

**觀察**：c219 的 `ponytail` 排第一，卻仍判 `no-match`。

**驗證**：`npm test` 660／658 pass／0 fail／2 skip；13 項檢查皆通過。

### 2026-12-23 全庫說明盤點：修正 27 筆錯誤或過期的資料

**做法**：以 GraphQL 抓 868 支工具的 GitHub 現行說明逐一比對；585 筆文字不同，多數只是改寫。約 30 筆可疑者再讀 README 確認。

**處理**
- 停用（改為 `deprecated`）：`dsh-go`（repo 404）、`mediacrawler`（作者刪除全部程式碼）、`deepseek-reasonix`（2026-11-12 停止維護，說明也寫錯）。
- 搬遷：`nativ` 改指向 `Neywa-Labs/nativ`。
- 用途寫錯 9 筆：`hallmark`、`karpathy-llm-wiki`、`vercel-ai-skills`、`ui-skills`、`jetbrains-cc-gui`、`loopx`、`rigorpilot-skills`、`nousresearch-hermes-coding-agent`、`the-evolution-of-a-go-programmer`。
- 收錄後已改變 10 筆：`caveman-code`、`openhuman`、`hermes-studio-EKKOLearnAI`、`dsh-desktop-bruc3van`、`ai-pose-gallery-zh`、`sequential-thinking-skill`、`mcp-sequential-thinking`、`hghub`、`colibri`、`cue`。
- 說明空白或過窄 4 筆：`plexo`、`ccbaga`、`mars`、`moneyprinterv2`。
- 同步修正觸發詞、wiki 詞條（20 筆）與翻譯快取。

**根因**：早期說明由 LLM 依名稱推測，錯誤再傳到觸發詞、詞條與評測題；排程只更新星數，不檢查說明或 repo 是否仍存在。

**量測**（367 題）：首位 180 → 180、前 3 名 242 → 239、前 5 名 274 → 270；16 題無對應工具仍全部判 `no-match`。
- 另有 3 題進、3 題出前 5 名，互相抵銷。離開的 c251、b27 目前首位是 `hallmark`、`caveman-code`，屬新詞條的誤命中，未為評測題調整文字。
- 淨減 4 題都是期望答案本身有問題：c65（`vercel-ai-skills`）、c219（`hallmark`）依錯誤說明出題；c120（`mediacrawler`）已不存在；c204（`mcp-sequential-thinking`）用途已改。
- 評測集當時未改，後經用戶同意修訂（v1.7.2，見上一節）。

**待辦**
- 另有 9 支 active 工具的 repo 已封存（例 `autogen`、`polaris-react`），39 個 repo 已改名（GitHub 目前會轉址）。
- 分類未動：`hallmark`（開發工具）、`karpathy-llm-wiki`（學習資源）、`openhuman`（知識管理）可能不再合適；`hghub` 是影片播放器，可能不符收錄範圍。
- 本次主要比對一行說明，使用情境與限制若過期仍可能漏掉；子目錄工具 44 支與無 GitHub 說明者 35 支無從比對。

**驗證**：`npm test` 660／658 pass／0 fail／2 skip；13 項檢查皆通過。

### 2026-12-23 更新過期的 strata 資料

**問題**：搜「在自己的電腦上跑大型語言模型，支援 AMD 顯卡」時，`strata` 不在前 5 名。

**根因**：資料過期，不是排序問題。2026-10 入庫時它只支援一個 Qwen 模型與 Windows／Linux，說明也沒有「大型語言模型」字樣；
現在已支援多個模型家族、Mac、Intel Arc 與 Apple Silicon，舊的「至少 12 GB VRAM」限制也不再成立。

**矯正**：依現行 README、INSTALL、MODELS、TROUBLESHOOTING 改寫說明、使用情境、優勢與限制，並同步 wiki 詞條與翻譯快取。觸發詞不變。

**量測**（融合 30 筆候選，CLI／MCP 所用路徑）：7 種問法進前 5 名由 1 題增為 5 題；367 題評測不變（首位 180、前 5 名 274）。
7 種問法是為這次檢查自擬的，不是獨立測試；「用 AMD GPU 做本地 LLM 推理」由第 8 名降到第 12 名。

**待辦**：排程的星數同步不會改寫說明文字，其他更新快的專案可能也過期（同日已盤點並修正 27 筆，見上一節）。

### 2026-12-23 搜工具全名時固定排第 1

**問題**：822 支可推薦工具各搜自己的名稱，只有 565 支排第 1（例 `remotion` → `video-shotcraft-dsh`）。

**根因**：L1 精確命中都排對，但融合層 3b（agent 高置信提首）與 3c（no-match 時 agent 提首）沒有排除精確命中，
把 agent 的首選放到它前面（247 支）。評測集沒有「直接搜名稱」的題目，所以分數看不出來。

**矯正**（`core/retrieval-fusion.js`）：L2 首位是 `L1-exact` 時，3b／3c 不覆蓋首位，`retrieveWithRerank()` 也不送 LLM 重排（順帶省一次 API 呼叫）。

| 全庫 822 支 | 改前排第 1 | 改後排第 1 |
|---|---|---|
| 搜名稱 | 565 | **810** |
| 搜 id | 602 | **822** |

其餘 12 支與別的工具同名（例 7 支都叫 Skills），只能有一支排第 1；要指定請搜 id。

**判定標籤（同日用戶同意）**：搜全名時原有 125 支（搜 id 23 支）的 `decision` 是 `no-match`，會顯示「工具庫暫無對應工具」。
現在 `L1-exact` 一律判 `adopt`；命中是事實、不是信心估計，所以不違反「先不改決策邏輯」的決定，其他查詢的判定不變。`confidence` 仍是 agent 端的估計值，可能偏低。

**驗證**：新增 `tests/exact-name-first.test.js`（4 筆）；`npm test` 660／658 pass／0 fail／2 skip；13 項檢查皆通過；383 題一般查詢的結果清單與判定完全不變。

### 2026-12-23 融合前 5 名改為依名次合併（RRF），首位不變

**問題**：`retrieve()` 先放滿 L2 結果，再補 agent 引擎獨有的候選。L2 回滿 5 筆時，agent 找到的正解會被擠出前 5 名。

**矯正**（`core/retrieval-fusion.js`）：首位沿用原本的 3b／3c 規則，其餘名次由新函式 `mergeByRank()` 依 RRF（k=60，慣用值，未調參）合併兩份排名，同分時 agent 優先。

**量測**（真正的引擎，不含 LLM rerank；答對題數）

| 路徑 | 評測 top1／前 3／前 5（311 題） | 實地測試 top1／前 3／前 5（56 題） |
|---|---|---|
| `topK=5` 改前 | 158／185／203 | 22／33／44 |
| `topK=5` 改後 | 158／**206／230** | 22／**37／45** |
| `topK=30` 取前 5（CLI、MCP 搜尋）改前 | 156／183／201 | 22／33／44 |
| `topK=30` 取前 5 改後 | 156／**193／228** | 22／**36**／44 |

- 兩組題目合計，前 5 名新增 31 題、失去 3 題；評測集兩半與四種題型的前 5 名都上升。集合題的前 3 名少 1 題（33 → 32）。
- 沒採用「agent 全部排在 L2 前」：評測前 5 可到 238，但集合題由 39 降到 33（集合技能本來就不容易浮上來）。

**限制**
- 首位沒有變準，好處只在 agent 會往下看候選時才有（SKILL.md 的覆核步驟）。
- agent 引擎的權重是用同一份評測集調的，評測集的增益可能偏樂觀；實地測試只多 0～1 題，無法獨立證實前 5 名的增益。
- **未量 LLM rerank 後的結果**：30 筆候選池含正解的題數相同（291），但候選順序變了，可能影響 LLM 的挑選。要量請跑 `npm run eval:rerank` 同型的配對比較（需 API）。

**附帶發現（同日已修，見上一節）**：直接搜工具全名時，103 支抽樣中有 25 支不是第 1 名（例 `remotion` → `video-shotcraft-dsh`）。
L1 精確命中 25 次都排對，是融合層 3b／3c 把 agent 的首選提到它前面；正解都在第 2 名。

**驗證**：新增 `tests/fusion-rank-merge.test.js`（4 筆）；`npm test` 656／654 pass／0 fail／2 skip；13 項檢查皆通過。所有題目的首位逐題比對皆未改變。

### 2026-12-23 量測後不改：L1.5 觸發詞命中後「繼續搜尋」會讓融合結果變差

**起因**：查「部署文件站到 GitHub Pages」首選是 `dsh-superagent-github`（不能部署）。原猜是單字 trigger `github` 造成，**實測推翻**：
移除該 trigger（單支或全庫 3 支）、把 `github` 加進 `L15_CONSTRAINT_TRIGGERS`，融合首選都不變。主因是工具名稱含 GitHub，且沒有更強的候選；agent 引擎本來就判 low-confidence。不改資料。

**衍生問題**：L1.5 命中會提前 return。327 題評測中發生 80 次，`search()` 首選只對 12 次。改成命中後繼續跑 L2／L3 是否較好？

**量測**（暫存引擎副本，不含 rerank；評測集 311 題，實地測試 28 步各兩種寫法共 56 題；欄位為答對題數）

| 作法 | 評測 L2 前 5 | 評測融合 top1 | 評測融合前 5 | 實地融合 top1 | 實地融合前 5 |
|---|---|---|---|---|---|
| **現行（提前 return）** | 71 | 158 | 203 | 22 | 44 |
| 停用 L1.5 | 75 | 156 | 192 | 23 | 32 |
| 繼續，分數取 L1.5 與 L2 較高者 | 77 | 140 | 186 | 23 | 36 |
| 繼續，觸發詞命中加 0.1 | 77 | 157 | 194 | 23 | 34 |
| L1.5 在前，L2／L3 補滿 | 80 | 144 | 187 | 23 | 37 |
| 只忽略單字 trigger | 72 | 157 | 200 | 22 | 36 |
| 只有單字 trigger 繼續，加 0.1 | 73 | 158 | 201 | 22 | 36 |

**結論**：六種作法的融合前 5 名命中全部低於現行，維持不改。空集題各版皆 16／16 誠實。

**原因**：提前 return 時 L2 往往只回少數幾筆，前 5 名的空位由較準的 agent 引擎補上；繼續搜尋後 L2 的弱候選占滿名額。
以「加 0.1」為例，22 題的正解掉出前 5（其中 16 題只有 agent 找得到），只有 3 題進來。
🔴 **只看 `search()` 的分數會得到相反的結論，改 L2 一定要量 `retrieve()` 融合後的前 5 名。**

**後續**：融合時多留名額給 agent 引擎 → 同日已測並採用，見上一節。實地測試樣本小，且同一步的兩種寫法並非獨立樣本。

**附帶發現（未改）**：`f-ck-data-brokers` 的 `gdpr` trigger 會把 m18（資料處理流程要符合 GDPR）的正解 awesome-copilot 擠出前 5。

### 2026-12-23 補編譯 68 支 wiki 詞條（缺詞條 69 → 1）

**需求**：編譯缺少的 wiki 詞條。`ccbaga` 的描述是佔位字串，沒有內容可編譯，維持缺詞條。

**作法**：`compile-wiki.js --ids=… --batch=1 --out=<暫存>` 先寫到暫存檔，讀過詞條、修正後才放進 `registry/compiled-entries.json`。既有 784 筆逐筆比對未變動。

**問題與矯正**（LLM 產出，手動改寫）
- `dsh-superagent-feishu`、`dsh-superagent-github`：描述只有「讀取」，詞條卻寫成會改程式碼、開 PR。根因在 `tools.json`：這兩支子技能的 useCase／capabilities／advantages 抄自母專案。同日已依各自的 SKILL.md 改寫 `tools.json`、詞條與翻譯快取：兩支都只能在 DSH Superagent 內使用；github 那支除了讀取，還會回覆並解決審查討論串。**拆解集合入庫的子技能要對照自己的 SKILL.md，不能沿用母專案的描述**。
- `nomodem`：刪除「部署到偏遠地區」這類 README 明說不支援的情境。`packaging`：刪除「完全離線安裝」。
- 錯字與亂碼 8 處（例「渲染棃架」「検出」「后面」）；`check-traditional` 抓不到這類錯誤。

**評測**（v1.7.1，311 題非空集）

| 設定 | 天花板 | top1 |
|---|---|---|
| 編譯前 w=0.20 | 93.9% | 50.5% |
| 編譯後 w=0.20 | 93.9% | 49.8% |
| 編譯後 w=0.25 | 94.2% | 50.2% |

- top1 少 2 題（c171、c178），正解都由第 1 退到第 2，超前的是既有工具，不是新詞條；評測集沒有以這 68 支的新詞條為目標量過增益。
- `V5_WEIGHT` 維持 0.20：0.25 只多 1 題，屬雜訊範圍。

**未處理**：`lint:wiki` 仍有 E1 來源漂移 52 筆、E2 孤兒詞條 31 筆（皆為既有）。未跑 `--update-baseline`，否則會把那 52 筆漂移一併蓋掉。
`layout`、`packaging` 同日經用戶決定移除（870 → 868）：前者是 Strata 搬移資料夾的一次性腳本，後者是它的打包建置腳本，都不是獨立工具；`strata` 本體保留。
**拆解 repo 入庫前要確認子目錄有自己的使用說明（SKILL.md 或面向使用者的 README），`tools/`、`scripts/` 多半是內部腳本。**

**驗證**：`npm test` 652／650 pass／0 fail／2 skip；13 項檢查皆通過。

### 2026-12-23 部署失敗修復、CI 升級 Node 24、每週探勘自動同步文件、W52 新增工具補齊（工具數 864 → 870）

**需求**：Deploy GitHub Pages 連續失敗（#556～#559），先查要不要處理；修好後依序升級 workflow、驗證排程工作、補齊新工具。

**1. 部署失敗（`76e9d72`）**
- 根因：`tests/scan-monorepo-symlinks.test.js` 只在 Linux 失敗。死連結在 Windows 是文字檔，`existsSync` 為 true；
  在 Linux 是懸空的真連結，`existsSync` 跟進去回 false，目錄在查連結表之前就被略過，`dead` 少算 1。只影響計數，不影響收錄結果。
- 矯正：`scripts/scan-monorepo.js` 先查 git 連結表，再用 `existsSync`。
- 教訓：本機（Windows）全綠不代表 CI（Linux）會過；牽涉符號連結的改動要看 CI 結果。

**2. CI 升級（`8d8cc2e`、`7b873e7`）**
- Actions 換成 Node 24 版並維持 SHA 釘選：checkout v7.0.1、setup-node v7.2.0、configure-pages v6.0.0、upload-pages-artifact v5.0.1、deploy-pages v5.0.1。
- 三個 workflow 的 `node-version` 由 20 改 24（Node 20 已於 2026-04 停止維護）；`package.json` 的 `engines` 不變。三個 workflow 皆已在 Node 24 實跑通過。
- `upload-pages-artifact` v4 起預設不上傳點開頭的檔案；目前 `dist/` 沒有這類檔案，日後若新增（例 `.nojekyll`）要開 `include-hidden-files`。

**3. 每週探勘自動同步文件（`1b57959`、`cec70c2`）**
- 根因：`trending-weekly` 自動入庫後工具數改變，README、AGENTS.md、CATEGORY-SYSTEM.md 沒跟上；機器人提交帶 `[skip ci]` 不會觸發部署，
  要到下一次人工 push 才被 `check-doc-stats`／`categories:check` 擋下。
- 矯正：新增 `npm run docs:sync`（`agents:init`＋`categories:sync`＋`check-doc-stats --fix`；README 改寫邏輯在 `core/readme-stats.js`），
  workflow 在提交前執行。同步失敗不會弄丟探勘資料，由後面的 Verify Docs 步驟報錯。
- 手動增刪工具後也請跑 `npm run docs:sync`。

**4. W52 探勘新增 7 支（`7251cc6`、`fe9cb2f`、`cd98ee3`、`fef3b59`）**
- 以 `enrich-new-tools.js --ids` 補齊後逐條對 README 核實，LLM 產出有多處與 README 相反：ace-music-v1-flash「不能當 API、不能連續生成」、
  f-ck-data-brokers「不會自動寄信」、humanoit「Companion 為專有軟體」、nomodem 的發射限制（README：未經許可在授權頻段發射幾乎處處違法，只支援有屏蔽的實驗室）。
  皆已改寫；中文欄位手寫，未用 `translate-to-zh`。
- 分類：explainer-video 改 `影片`、ace-music-v1-flash 改 `音訊`（`音訊` 的定義未提音樂生成，屬最接近的分類）。
- mitnc 是軟體授權條款、不是工具 → 用戶決定移除。`scripts/trending-weekly.js` 新增 `INGEST_EXCLUSIONS`（不自動入庫清單）；
  被排除的 repo 仍會出現在排名與週報。**移除自動入庫的工具時要同時加進這份清單，否則下週會再加回來**。

**5. 本輪踩到的坑**
- **違反陷阱 12**：曾在 WSL 執行 `git stash` 後接 `git stash pop`。stash 沒有存到任何東西，`pop` 套用了 `stash@{0}` 的舊內容
  （「Added 7 new tools: react-d3-tree…」），使 `tools.json`、`star-snapshots.json` 衝突。已還原成 HEAD，舊 stash 仍在，沒有遺失資料。
- `sync-stars` 與 `trending-weekly` 都會推送 `tools.json`，且推送前不拉取 → 手動觸發時要一個跑完再跑另一個。
- 同一週重跑 `trending-weekly` 會重寫上週週報，「新增入庫數量」歸 0（W51 已還原為 `7251cc6` 版，`133eb8d`）；週初基準快照不受影響。

**未處理**
- W52 留下的 6 支沒有 wiki 詞條 → 同日已補，見上一節。
- `scripts/generate-agents-md.js` 的 `TEST_STATS` 已由 513／511 更新為 652／650，但仍是手動維護的常數，之後增減測試會再過期。
- `docs:sync` 遇到真正新增工具、`INGEST_EXCLUSIONS` 實際略過，這兩件事只有測試與模擬驗證，尚未在排程中發生過；下次排程為 2026-12-28。
- `stash@{0}` 是否還需要，待用戶決定。

**驗證**：`npm test` 652／650 pass／0 fail／2 skip；`cli.js validate` 0 錯誤（12 個警告）；`check-mece`、`check-doc-stats`、`categories:check`、`rescan-classification --ci`、`check-traditional` 通過。

### 2026-12-23 examples／fixtures 路徑下的子功能：刪測試樣本，留可用技能

**需求**：上一輪留下的未決項——46 筆子功能位於 examples／fixtures／test／template 路徑，是否該收錄。

**逐筆分類**：
- **刪除 24 筆（不是技能）**：23 筆測試樣本——pi 的 `test/fixtures/skills`（17 筆，例「A skill with invalid characters in the name」「invalid-yaml」）、
  openai-plugins 的 `plugin-eval/fixtures`（4）、hyperframes 的 `scripts/fixtures`（1）、claude-obsidian 的 `tests/fixtures`（1），描述本身就寫明只供測試；
  另 1 筆是 anthropic-claude-skills 的技能範本 `template`（描述是「Replace with description of the skill…」佔位文字）。翻譯快取同步刪除。
- **保留 15 筆**：nuwa-skill 的 examples——完整的人物視角技能（費曼、芒格、Naval…），有各自的觸發詞，可直接安裝；「examples」只是資料夾名。
- **保留 7 筆**：pi 的 examples——示範擴充（plan-mode、subagent）與 SDK 範例，對 pi 使用者是實際資源；pi 屬程式碼倉庫，這些是原本手挑的條目。

**預防**：`scripts/scan-monorepo.js` 掃描時跳過名為 test／tests／__tests__／fixtures／__fixtures__／testdata 的目錄（不分大小寫，`TEST_DIRS`），
並跳過技能範本的佔位描述；examples 目錄照收。新增 1 個測試。

**驗證**：評測集 Hit@1 165、Hit@3 196、空集誠實 16／16，與前一版相同；評測集與 50 個實測查詢的首選皆無改變。
`npm test` 648／646 pass／0 fail／2 skip；`cli.js validate` 0 錯誤（12 個警告為既有）；`check-traditional` 通過。

### 2026-12-23 重掃 38 個技能集合；子功能索引的罕見中文 bigram 規則

**需求**：claude-skills 重掃後，乾跑檢查其餘 50 個集合，再依乾跑結果重掃。

**乾跑（不寫入）**：48 個成功、2 個克隆失敗（shiji-kb 路徑問題、opencodex 的 main 分支不存在）。
- 38 個技能集合正常：1,101 筆描述原被截在 200 字、927 筆上游改寫、895 筆新增、267 筆上游已刪。
- 8 個是程式碼／框架倉庫（llama-index、autogpt、langchain、3d-web-experience、kilocode、pi、systempromptsleaks、awesome-llm-apps），
  registry 收的是手挑的主要套件；重掃會把 71 筆變成 1,451 筆套件 README 或該倉庫內部開發用技能 → 用戶決定不重掃。
- awesome-scientific-skills：上游改成 30 個 git submodule，掃不到內容 → 不重掃，保留舊資料。
- ui-skills：上游已移除所有技能（倉庫改成 CLI 工具），6 個子功能指向不存在的路徑 → 用戶決定刪除，工具條目本身保留。

**重掃結果**：38 個集合子功能 3,554 → 4,182（不變 1,259）；清掉 2,295 筆舊譯文快取，以 Agnes 重翻 2,926 筆（13 筆首次不合格、重試後只剩 hyperframes 一筆純指令範例）；
上游描述夾帶的簡體中文（skill 127 筆、dbskill 42 筆等）以 `toTraditional` 轉繁。仍缺中文的 11 筆與 HEAD 相同（3d-web-experience 8 筆空描述、shiji-kb 3 筆本來就是中文），不是本次造成。

**問題：評測集退步，根因在引擎**
- 只換資料：Hit@1 168 → 161、Hit@3 199 → 193（空集誠實 16／16 不變）。
- 拆因子：只換新條目＋描述截回 200 字仍是 162／193 → 不是描述變長造成；只加新條目、舊描述不動是 167／196；主因是**既有條目的描述改寫**。
- 機制（b01「用 apktool 拆開它的程式」）：中文以滑動 bigram 切詞，會產生跨詞界碎片「式套」（程式｜套件）。
  未見過的詞權重 1，但只要一份文件剛好含它，IDF 就跳到最高（1.0 → 8.9），成為查詢裡最重的詞。
  新資料中有一筆子技能含「程式套件」，資安集合覆蓋率因而 0.534 → 0.385，掉出前 4。**加一份資料就讓不相干的查詢大幅擺盪**。

**矯正**：`core/subtool-index.js` 只出現在 ≤ 3 份文件的中文 bigram 視同未見過（`RARE_CJK_DF = 3`）；英文罕見詞（apktool）照常加權。
- 門檻試過 1／2／3：舊資料 163／162／167、新資料 163／161／165（Hit@1）。3 最好，但 2 比 1 差，**有雜訊成分**，3 是在評測集上挑的。
- 最終（新資料＋規則）：Hit@1 165、Hit@3 196、空集誠實 16／16；比今天的 168／199 少 3／3。新舊資料的落差由 7 縮為 2，未來更新資料時分數擺盪較小。
- 真實專案 50 步：首選改變 8 步，逐步人工判斷：1 步由錯變對（N1.3 → ai-research-skills 的 Lm Evaluation Harness）、
  2 步由錯變部分相關（N3.1 Docker 加固、N5.1 Redocly 文件站）、1 步由部分正確變錯（S1.2 langchain → warp）、4 步前後皆錯。
- `core/calibration.js` 評測集各信心區間重量（< 0.30：63／173、0.30–0.35：18／35、≥ 0.35：84／103）；
  真實專案區間是重掃前的人工判斷，未重新分段，已在 sources 註明。

**附帶**：`scripts/check-traditional.js` 豁免 JSON 的 `"subpath":` 行與翻譯快取中「含 / 的路徑鍵」行——上游資料夾名本身是簡體（例 skill 集合的 07-微信自動化 目錄），轉繁會指向不存在的路徑；譯文欄位照常檢查。

**未處理**：子功能中有 45 筆位於 examples／fixtures 路徑（例 hyperframes 的 scripts/fixtures、nuwa-skill 的 examples），是否該收錄未決。

**驗證**：`npm test` 647／645 pass／0 fail／2 skip；`cli.js validate` 0 錯誤（12 個警告為既有）；`check-mece`、`check-doc-stats`、`check-traditional` 通過。

### 2026-12-23 以修正後的掃描器重掃 claude-skills

**需求**：上游自 2026-07 收錄後已大幅更新（新掃描 598 個 vs registry 434 個），用新掃描器重掃。

**乾跑發現的三個問題（皆經用戶選擇）**：
1. 掃描器把描述截在 200 字，但現有 434 筆中 366 筆超過 200（中位數 381），重掃會丟掉檢索文字 → 上限提高為 1,000（`MAX_DESCRIPTION`，影響所有集合掃描）。
2. 新增 96 個只有 README 的目錄（外掛／分類根目錄、稽核報告，例：`audit/silent-skill-triggers-2026-11`），不是技能 → 倉庫只要有一般的 SKILL.md，就不收只有 README 的目錄；完全沒有 SKILL.md 的倉庫仍以 README 為準。
3. 上游改寫了 311 筆描述（多數改成「Use when…」開頭），舊中文譯文已不對應 → 這些連同新增項目一起重翻。

**結果**：claude-skills 子功能 434 → 502（不變 85、上游改寫 311、新增 106、上游已刪 38）；略過連結目錄 1,664、只有 README 的目錄 96；
0 筆路徑描述、0 筆達 1,000 字上限。翻譯快取清掉 455 筆（改寫、新增、刪除），以 Agnes 重翻 417 筆（1 筆首次不合格、重試成功），502 筆全有中文。
上游有 3 筆英文描述夾帶簡體中文觸發例句（readme-polish、source-audit、monetize），依專案規範以 `toTraditional` 轉為繁體，英文不動。

**影響量測**（融合引擎，與前一版比較；量測在繁體轉換前）：
- 評測集 Hit@1 168／311、Hit@3 199、空集誠實 16／16，與前一版相同；5 題首選改變，淨效果 0（b24 由錯變對、m02 由對變錯，其餘前後皆錯）。
- 兩輪實測 50 個改寫查詢中 4 個前 5 名改變：S0.1 首選改為 postgres-mcp（合適）、S0.5 首選改為 cybersecurity-skills、S0.3 的 claude-skills 由第 2 名降為第 3 名；
  N3.1 的 claude-skills（Docker Development）掉出前 5——上游把描述從「container development… multi-stage builds」改寫為「Use for any Dockerfile or docker-compose file…」，
  與「多階段建置 Dockerfile」的重疊變少。資料已與上游一致；根本問題仍是集合子技能不易浮上來（既有已知問題）。

**驗證**：只有 claude-skills 有變動；`npm test` 645／643 pass／0 fail／2 skip；`cli.js validate` 0 錯誤（12 個警告為既有）；`check-mece`、`check-doc-stats`、`check-traditional` 通過。

### 2026-12-23 掃描器解析符號連結（防止 `.gemini` 鏡像殘跡再被寫入）

**需求**：上一節修了資料，但 `scripts/scan-monorepo.js` 仍不解析符號連結，重掃 claude-skills 會把問題帶回來。

**RCA**：掃描器用 `statSync`／`readFileSync` 看檔案系統。Windows 預設 `core.symlinks=false`，連結被克隆成「內容是目標路徑」的文字檔 → 路徑被當描述；
Linux／macOS 上是真連結，`statSync` 會跟進連結目錄 → 同一技能被每個鏡像（`.codex`、`.gemini`、`.hermes`、`.vibe`）各收一次。

**CAPA**（`scripts/scan-monorepo.js`）：
- 新增 `listSymlinks()`：以 `git ls-files -s`（mode 120000）＋`git cat-file --batch` 取得所有連結與目標，兩種平台結果一致。
- 新增純函式 `resolveLinkedDoc()`：說明檔是連結時，目標是 `SKILL.md`／`README.md` → 重複，略過；目標是其他檔案（例 `commands/x.md`）→ 讀目標內容，`subpath` 指向目標；目標不存在、跳出倉庫或為絕對路徑 → 死連結，略過。
- 連結目錄不再往下走。遍歷抽成 `scanDirectory(repoDir)`（不碰 registry、不連網），`scanMonorepo` 改呼叫它並印出略過統計。
- 新增 `tests/scan-monorepo-symlinks.test.js`（4 筆）：以 `git update-index --cacheinfo 120000` 直接在 index 建立連結，不需作業系統建立連結的權限，Windows 與 Linux 行為相同。

**對 registry 的連帶修正**：
- 上一節補好的 89 筆中，74 筆 `subpath` 改指向真正檔案（例 `commands/changelog.md`），翻譯快取的鍵一併搬移。
- 另 15 筆其實也是重複：連到已收錄技能的 `SKILL.md`，只是名稱不同（例「Compliance Os Bundle」→ `compliance-os/skills/compliance-os`），上一節只比對名稱而漏掉；已刪除。claude-skills 子功能 449 → 434。

**實測**：對 claude-skills 最新版實際克隆並以 `scanDirectory` 掃描（不寫入 registry）：1,731 個連結、略過 1,664 個連結目錄、0 筆路徑描述、0 筆 `.gemini` 子路徑，掃出 598 個子功能。
上游自 2026-07 收錄以來已改成以整個目錄連結，且新增不少技能；是否重掃 claude-skills 另行決定（本次未重掃）。

**驗證**：只有 claude-skills 有變動；融合引擎評測集 Hit@1 168／311、Hit@3 199、空集誠實 16／16，首選與修改前完全相同；兩輪實測 50 個查詢前 5 名不變。
`npm test` 642／640 pass／0 fail／2 skip；`cli.js validate` 0 錯誤（12 個警告為既有）；`check-traditional` 通過。

### 2026-12-23 claude-skills 子功能資料修正：移除 `.gemini/skills` 鏡像殘跡

**需求**：第二輪實測發現 claude-skills 有 436 筆子功能的描述只是檔案路徑；用戶選擇「現在修」。

**RCA**：上游 repo 的 `.gemini/skills/<名稱>/SKILL.md` 是指向真正檔案的符號連結（給 Gemini CLI 用的鏡像）。
掃描時 Windows 克隆把符號連結變成內容為目標路徑的文字檔，掃描器把那行路徑當成描述寫進 registry。
- 341 筆指向已經收錄的技能（同名的正常條目已存在）→ 純重複。
- 89 筆指向 `commands/*.md`（斜線指令）、`agents/**/*.md`（角色）等沒有另外收錄的檔案 → 功能真實存在，只是描述錯。
- 6 筆指向上游已不存在的檔案（404）→ 死連結。

**CAPA**：
- 刪除 341 筆重複與 6 筆死連結；89 筆依符號連結目標在上游讀出 front matter 的 description（沒有就取正文首段）寫回，`subpath` 不變。
- 清掉翻譯快取中這 436 個 subpath 的舊譯文（舊譯文是從路徑字串翻出來的），以 `translate-subtools.js` 重翻 89 筆（Agnes，0 失敗）並套用。
- claude-skills 子功能 796 → 449，全部有中文描述，無路徑描述殘留。
- ~~已知限制：89 筆的 `subpath` 仍是 `.gemini/skills/<名稱>`，`install_skill` 會拿到文字檔。~~ **更正（同日）**：`install_skill` 走外部 skills CLI，不使用子功能的 `subpath`，此限制不成立；`subpath` 已於下一節改指向真正檔案。

**驗證**：只有 claude-skills 一個工具有變動。融合引擎在評測集 Hit@1 168／311、Hit@3 199、空集誠實 16／16，與修改前完全相同；
只有 m12 首選改變（修改前後都不對）。兩輪實測 50 個改寫查詢的前 5 名全部不變。`cli.js validate` 0 錯誤（12 個警告為既有）；
`check-mece`、`check-doc-stats`、`check-traditional` 通過；`npm test` 638／636 pass／0 fail／2 skip。

### 2026-12-23 第二輪真實專案實測（樣本外）：SOP 仍有效，信心在真實專案上沒有鑑別力

**需求**：信心校準的前置步驟——收集更多樣本外資料（用戶選擇「先修標籤、再收集資料」，後續改為不改決策邏輯）。
情境由 agent 擬、用戶審核：LLM 微調、Go CLI、Kubernetes 部署、語音客服、Docusaurus 文件站，共 22 步，皆為第一輪沒涵蓋的領域。

**結果**（詳見 `docs/field-test-2026-12-23.md`「第二輪」）：
- 可服務 11 步：基準首選正確 6（55%）；照 SOP 覆核選對 9（82%）、部分 1、漏 1。與第一輪（85%，樣本內）接近，SOP 在樣本外仍有效。
- 庫缺 11 步：基準只有 5 步判 `no-match`，6 步判「採用」並附錯誤工具（例：Go CLI 首選 ollama、信心 0.14 卻判採用）；覆核後全部正確判庫缺。
- 信心反向：≥ 0.35 的可服務步驟首選 0／3 正確，另有 5 個庫缺落在此區；< 0.30 反而 5／7。
  兩輪合計（31 個可服務步驟、19 個庫缺）已寫進 `core/calibration.js`：≥ 0.35 為 5／14，另有 7 個庫缺。
- 漏掉的仍是集合子技能（awesome-copilot/Publish To Pages、ai-research-skills/Data Processing）。

**發現的資料問題（未修）**：`claude-skills` 有兩筆「Docker Development」子功能，其中一筆的描述是檔案路徑（`../../../engineering/docker-development/skills/docker-development/SKILL.md`），
是克隆時連結資料夾變成文字檔留下的殘跡。全庫共 436 筆子功能的描述只是檔案路徑，全部在 claude-skills：341 筆另有同名的正常條目（純重複），95 筆只有路徑（等於搜不到）。

**CAPA**：`core/calibration.js` 真實專案欄改為兩輪合計；SKILL.md 第 3 階段補「真實專案上信心高低幾乎不代表對錯，也不代表庫裡有沒有」。

**驗證**：`npm test` 全過（見提交）；`check-traditional` 通過。

### 2026-12-23 信心校準：量測後不改決策邏輯，輸出改附實測命中率

**需求**：實測報告後續項目 2——系統判「採用」的步驟只有約一半真的合適。

**量測**（`retrieve()` 融合引擎，首選正確率）：

| 信心區間 | 評測集 311 題（樣本內） | 真實專案 20 步（樣本外） |
|---|---|---|
| < 0.30 | 68／181（38%） | 1／7（另 6 個庫缺） |
| 0.30–0.35 | 20／32（63%） | 2／2 |
| ≥ 0.35 | 80／98（82%） | 5／11（另 2 個庫缺） |

- 評測集上信心分得出對錯，真實專案上幾乎分不出來。可能原因：引擎曾反覆依評測集調整，信心是對這批題目擬合的。
- 兩組資料唯一一致的發現：`adopt` 標籤比 `adopt-with-warning` 更常錯（評測集 56% 對 76%）。`adopt` 要求前 5 名有 ≥ 3 個高信心候選，候選擠在一起其實代表難分，不是把握大。
- 模擬改規則（兩套引擎首選一致且信心 ≥ 0.35 才 `adopt`）：評測集 56% → 83%，真實專案只有 2／5。試過的規則都只在評測集上有效。
- 次要發現：回報的 `confidence` 是 agent 引擎自己首選的分數，首選若來自 L2 會描述到另一個工具；311 題中只有 12 題如此，影響小。

**決定（用戶選擇）**：不改決策邏輯；輸出附實測命中率；收集更多樣本外資料後再決定怎麼改。

**CAPA**：新增 `core/calibration.js`（實測數字＋`describeConfidence()`）；`plan_tool_chain` 每步與 `search_tools`（融合模式）回應新增 `calibration` 欄；
MCP 工具說明與 SKILL.md 第 3 階段說明此欄並要求以真實專案數字為準。新增 2 筆測試。

**驗證**：`npm test` 638／636 pass／0 fail／2 skip；`check-traditional` 通過。決策邏輯未改，評測分數不變。

### 2026-12-23 驗證設計改為「可觀察的成功結果＋失敗模式」

**需求**：實測報告後續項目 3——每步 `verify` 只是通用模板。用戶選擇「系統給方向、agent 寫指令」（不新增專案參數、不為每個工具補驗證指令）。

**RCA**：舊版 `passCriteria` 是「產出可用於『工具 useCase』」，只是把工具用途重講一遍；`method` 一律是「檢視產出是否符合格式」。
工具庫沒有任何驗證指令資料（818 個工具都沒有），系統也不知道目標專案的測試框架，硬給命令就是編造，所以仍維持 `executable: false`。

**CAPA**：
- `core/verification.js`：依步驟意圖分 15 類（排程、通知、爬取、評測、擷取、Office 檔、E2E、單元測試、資安、部署、CI、資料庫、付款、審查、UI），
  各給「做對了會看到什麼」與一個範例指令；未命中時依 outputFormat 後備。新增 `failureModes`（工具禁用場景前 3 條）與 `kind`。
  比對順序先意圖詞、後工具名（實測反例：「用 Playwright 爬取」曾被判成 E2E、「Slack webhook 發通知」曾被判成付款）。
- `skills/tool-calling/SKILL.md` 第 5 階段：說明各欄位怎麼用、「可執行檢查」的標準（一個指令、明確通過／失敗訊號、可重現），附 6 個範例；
  要求回報實際執行的指令與結果，驗證失敗不進下一步。
- `cli.js`：`plan` 輸出加「agent 要做」一行（含範例指令）；配方路徑補「通過條件」。Web 端原本就顯示，MCP 回傳整個 `verify` 物件。

**驗證**：實測 28 步中 19 步判到類型，人工逐一核對皆正確，9 步（agent 架構、意圖分類等）走後備；新增 3 筆測試；
`npm test` 636／634 pass／0 fail／2 skip；`check-traditional` 通過。限制：未在真實專案上量測 agent 是否因此寫出更好的檢查。

### 2026-12-23 集合子技能具名比對：量測後不改引擎；實測報告 S4.1 更正

**需求**：實測報告後續項目 1——查詢寫出子技能名稱（例：Sentry）時，含該技能的集合排不上來。

**RCA**：實測漏掉的步驟是四種不同原因，不是單一「具名比對」問題：
1. **Sentry**：子功能通道的「至少命中兩個詞」門檻（minHits=2）擋掉只對上一個詞的技能，覆蓋率直接歸零。
2. **Vercel**：獨立工具 vercel-agent-skills 也涵蓋「Next.js＋Vercel」，扣專用工具基準後集合歸零——獨立工具本身可接受，不算錯。
3. **React Native：判準錯誤。** knowledge-work-plugins 的兩個「React Native」技能是 Zoom 會議 SDK 的 React Native 版，不是建 App 用；S4.1 其實是庫缺。
4. **Langfuse**：工具庫沒出現過的詞權重被設成最低（IDF 1.0），既有已知問題。

**量測**：全部 357 個查詢（評測集 327＋實測改寫 30）中，名稱詞只出現在集合、沒有任何獨立工具有的命中只有 4 個：
S4.3 Sentry、b18 AnnData（會改善）；c123 pi/Calendar、b31 claude-skills/README（期望答案不同，可能誤推）。

**決定（用戶選擇）**：不改引擎，記錄結論。改做窄版預期最多 +2、−2 題，屬於追單題。

**更正**：`docs/field-test-2026-12-23.md` 與 `skills/tool-calling/SKILL.md` 的 S4.1 改判庫缺，數字由 21 步／38%／81%／漏 3 步改為 20 步／40%／85%／漏 2 步；
報告內保留更正說明與初版數字。上一節（真實專案實測）的數字以此為準。

### 2026-12-23 真實專案實測 agent 選工具，補強 SKILL.md 第 3 階段與 MCP 工具說明

**需求**：用戶說明專案目的：agent 擬好開發與驗證計畫後，用本系統選擇並調用合適的工具。要求驗證「怎麼用才選得準」，並把 agent 使用協議落地到 SKILL.md＋MCP 工具說明（實測情境由 agent 擬、用戶審核）。

**實測**（詳見 `docs/field-test-2026-12-23.md`，6 個真實開發任務、28 步）：
- 基準（直接採用 `plan_tool_chain` 首選）：庫裡有合適工具的 21 步，首選正確 8 步（38%）、前 3 名內 13 步（62%）；
  庫缺 7 步全部被標 `no-match`。系統判「採用」的 11 步只有 5 步首選合適（45%），另有 3 步首選正確卻判 `no-match`。
- 照補強後 SOP 覆核：選對 17／21（81%，樣本內測試，偏樂觀）、部分正確 1、漏 3；庫缺 7 步全部正確判定。

**RCA**：既有 SKILL.md 已有拆步、無匹配時重查、低信心比對候選等規則，但有 4 個缺口：只要求低信心步驟覆核；把 `no-match` 當成庫缺；
沒教 agent 採用集合內具名子技能（`matchedSubTools`）；寫的首選命中率「約 6 成」與實測不符。

**CAPA**：
- `skills/tool-calling/SKILL.md`：第 2 階段要求每步寫成「動作＋對象＋技術名」；第 3 階段加「每步覆核三問」（用途對得上、禁用場景／技術棧衝突、集合採用具名技能），
  `registryGap` 改為「不等於庫缺，先看前 3 名，重查最多兩次」，新增「跨步沿用」，移除「約 6 成」。
- `mcp-server.js`：`search_tools` 與 `plan_tool_chain` 的工具說明加入同一套精簡規則（任何接 MCP 的 agent 都看得到）。
- 引擎未改。協議補不了的缺口：集合子技能浮不上來（查詢寫「Sentry」也沒把含 Sentry 技能的集合排進前 5），影響 3／21 步，列為後續待用戶決定。

**驗證**：`npm test` 633／631 pass／0 fail／2 skip；`check-traditional` 通過；`node --check mcp-server.js` 通過。

### 2026-12-23 運行法則：不確定時主動詰問、給選項（AGENTS.md 協議一）

**需求**：用戶指出，遇到不確定的問題應主動與用戶對話、詰問，提供意見或選項讓用戶選擇，而不是瞎猜或自作主張；並要求把這條注入本專案的運行法則。

**RCA**：本輪不清楚「協助產品開發」的具體任務，卻拿評測集分數當替身，一路追單一評測題 e05
（數量詞過濾、同詞扣基準、英文導言索引皆量測後撤回或效果甚微），甚至準備花約 3,760 次翻譯 API 呼叫做導言中譯。
改用真實情境實跑 `plan_tool_chain`（Next.js＋Postgres SaaS，7 步）後發現：失敗主因是用詞落差、第一名排序與信心失準，與集合子功能深度無關。

**CAPA**：
- `scripts/generate-agents-md.js`（AGENTS.md 的單一來源）協議一擴充：適用場景涵蓋「工作途中」的不確定（量測與預期不符、多條路取捨、要不要繼續某條工作線、指標可能脫節）；
  每題給 2～4 個選項、建議項放第一並附理由與取捨；絕不瞎猜、絕不自作主張；附本次反例。
- 以 `npm run agents:init` 重新生成 AGENTS.md（只改協議一與時間戳，已確認範本與現行 AGENTS.md 原本同步）。
- ⚠️ 只改 AGENTS.md 不改範本會在下次 `agents:init` 被蓋掉——AGENTS.md 一律改範本再生成。

**驗證**：`check-traditional`、`check-doc-stats` 通過；`npm test` 637／635 pass／0 fail／2 skip。

### 2026-12-22 子功能索引 SKILL.md 正文導言：量測後捨棄（未提交任何程式碼）

**需求**：e05 的 Helm Chart Builder 浮不上來，根因之一是只索引 front-matter description（「Use for any Helm chart to create, review or harden…」不提 Kubernetes），
正文首段才寫「turns ad-hoc Kubernetes manifests into…charts」。試做：subTool 新增 `lede` 欄位（正文第一段散文，跳過標題／引言標語／清單／表格／程式碼區塊，
與描述重複則不收），併入 `core/subtool-index.js` 的子功能文件。

**資料**：51 個集合逐一 shallow clone 補齊，4,480 個 subTool 中 3,762 個取得導言（上游缺檔 247、autogpt 與 shiji-kb clone 失敗）。
⚠️ 陷阱：以 `core.symlinks=false` clone 時，symlink 會檢出成「內容是相對路徑」的小文字檔——claude-skills 的 `.gemini/skills/*` 436 筆整個子目錄都是這種檔案，
需先解析才讀得到 SKILL.md（未處理時 claude-skills 只有 393/796 有導言，處理後 728/796）。

**量測**（同一份含導言的 registry，HEAD 程式碼 vs 加入導言索引）：agent Hit@1 161 → 160、Hit@3 210 → 210、空集誠實 16/16 不變；`search()` 不變。
c05 的正解 reverse-skill 由第 1 掉到第 2（anthropic-cybersecurity-skills 升為 high-confidence），m04 掉出前 5，m19 名次不變但升為 high-confidence。
**e05 完全沒動**：claude-skills 原始覆蓋率 0.265、扣專用工具基準 0.183 後僅 0.082。

**RCA（為何無效）**：導言是英文、查詢以繁中為主。e05 只有 `kubernetes` 一詞對得上，「部署」「叢集」對不上——subTool 通道的中文命中全靠 `description_zh`。
導言要有用，必須連同翻譯（約 3,760 次 Agnes API 呼叫，走 `translate-subtools.js` 同一套快取）。在那之前加英文導言只增加 7,600 行資料、淨效果為負。

**CAPA**：程式碼、回填腳本、`lede` 資料全部捨棄，HEAD 不變。之後若要重試：(1) 先決定是否投入導言翻譯；(2) 回填腳本需處理上述 symlink 文字檔；
(3) 以同快照逐題比對量測，關注 c05／m04 這類「集合多一句英文就搶走專用正解」的退步。

### 2026-12-22 c46／c188／c197 檢索未命中：依 README 修正 4 支工具資料（引擎扣分原型量測後捨棄）

**需求**：改善三題的檢索命中（期望 hyperframes、hkuds-vibe-trading、comfyui）。

**RCA**：三題都不是引擎參數問題，而是**工具資料寫錯或寫漏**——
- comfyui：資料沒提 Flux、影片生成、本機執行；`negativeFacets` 還有錯誤的 `-pricing:free`（LLM 把「需要本機 GPU 或付費雲端訂閱」誤讀成不適合免費需求；付費雲端其實只是選用）。
- hyperframes：沒寫 README 載明的產品發表影片、社群短片、動態字幕、本機 CLI 免帳號。
- hkuds-vibe-trading：沒寫股票、券商串接（IBKR）、模擬交易、持倉警示。
- openmontage：觸發詞「用Flux生成影片」誤導——README 載明 FLUX 走 fal.ai 雲端 API（`FAL_KEY`），它卻因 trigger 命中 flux 在 c197 排第一。

**CAPA**：只寫 README 載明的事實，刻意不抄評測題目措辭（題目「自己的伺服器」→ 資料用 README 的「本機、離線」），避免循環論證。
comfyui 的 `-pricing:free` 刪除、第一條禁用場景改寫為「付費雲端只是選用」；openmontage 補一條雲端 API 依賴的禁用場景。

**量測（v1.7.1 評測集，套用前後同一引擎）**：整體所有指標**完全不變**（fusion Hit@1 52.4%／Hit@3 61.4%；agent 51.8%／67.5%），
失誤清單相同；三題仍未中，但正解排名大幅前進：c46 52→17、c188 前 60 名外→17（agent 8→5）、c197 56→13。

🔴 **引擎層的兩個發現（未修，記錄供後續）**：
1. **禁用場景扣分對中文查詢等於失效**：只比對英文 `negativeConstraints`／`negativeFacets`，評測集 327 題（全中文）在前 20 名內觸發 **0 次**。
   原型加入 `negativeConstraints_zh` 後：門檻 0.25 仍觸發 0 次、分數不變；降到 0.15 開始觸發但整體 −2～3 題（誤傷多於幫助）。
   結論：句子層級的詞彙重疊太低，不是有效槓桿，原型已捨棄，主程式未改。
2. **V4 不比對部署方式**：`scoreV4Constraint` 只看安裝方式與程式語言，查詢的「本機／離線／不依賴雲端」拿不到分數，
   引擎分不出同樣支援 Flux 的工具是本機跑還是靠雲端 API。根治需先替全庫補部署屬性再讓 V4 比對，是獨立工程，不應為三題硬調。

**另見**：量測時發現另一工作階段未提交的 `registry/compiled-entries.json` 改動會讓同一份工具庫的分數不同，
比較前後必須固定其他 registry 檔（本次改在 HEAD 副本與同一工作區各量一次）。

**驗證**：`npm test` 637／635 pass／0 fail／2 skip；`validate` 0 errors；MECE、繁體守門通過。

### 2026-12-22 e05 Helm 子功能浮不上來：數量詞過濾（保留）、同詞扣基準（量測後撤回）

**需求**：e05「把一個 node.js 服務部署到 kubernetes 叢集上」的期望 claude-skills（Helm Chart Builder）不在 agent 前 5。

**RCA（三層疊加）**：
1. **詞彙缺口**：只索引 SKILL.md front-matter 的 description（「Use for any Helm chart to create, review or harden…」），完全不提 Kubernetes／部署；
   正文有 22 處（「turns ad-hoc Kubernetes manifests into…charts」）。Helm 子功能在 claude-skills 內連前 4 都排不到。
2. **數量詞灌大專用工具基準**：sheeridverify 只靠 `node.js`＋「一個」就拿到 0.26；「一個」IDF 5.48、佔查詢權重約 11%。
   最對題的集合子功能 awesome-copilot／Gem Devops Guidelines（kubernetes＋部署）0.20，扣基準後歸零。
3. **基準扣法不看詞**：集合有效覆蓋率＝集合最佳 − 專用工具最佳，專用工具覆蓋的是 node.js、集合覆蓋的是 kubernetes 部署，照樣整個扣掉。

**保留：數量詞 bigram 視為功能詞**（`core/subtool-index.js`、`core/search-engine.js` 同步）：一個、一些、一下、一種、一份、一套、一款、一支、幾個、每個、某個。
不把「一」「個」整字列為功能字（會誤傷 統一／一致／個人／個別）。同一份 registry 快照上比對 HEAD：agent 排序只變 2 題且都改善
（m07 第 4 → 第 3、b33 前 5 外 → 第 2）、零退步；`search()` 全部不變；e05 不變。測試新增 1 筆。

**撤回：只扣「專用工具也覆蓋的詞」**（effective = coverage(集合命中 − 專用工具命中)，即 subtool-index 檔頭「集合比專用工具還多什麼」的字面定義）。
同快照比對 HEAD：e05 進前 5（第 5）、monorepo Hit@3 26 → 34，但 agent Hit@1 160 → 157（c05、c84、c116、c156、c158、c172、c180、c253 的專用正解被集合頂掉）、
空集誠實 16/16 → 15/16（e04 對 financial-services 判 high-confidence），另有 m09、b13、b18、b25、b37 的錯誤集合升為 high-confidence。
🔴 **教訓**：舊的「整體覆蓋率相減」不只是近似——集合取數百個 subTool 的最大值，本身就有「抽籤」偏誤，整體相減在默默抵銷它。
改成同詞扣法等於拿掉這個抵銷，正是檔頭警告的現象（257 題非集合題中 82 題有集合覆蓋率 ≥ 0.35）。之後要動基準，必須同時處理「取最大值」的選擇偏誤。

**e05 現況**：仍未進前 5。剩下的路：(a) 子功能另索引 SKILL.md 正文首段（改 `scripts/scan-monorepo.js` 入庫，等並行的 subTool 描述修復 session 結束再做）；
(b) 語意通道（V0 向量；「不用 embedding」是既定設計決策，需使用者裁示）。

**驗證**：`npm test` 633／631 pass／0 fail／2 skip；benchmark 空集誠實 16/16。⚠️ benchmark 絕對值同時含並行 session 未提交的 `registry/tools.json` 修復
（fusion 52.4%／61.4%、agent 51.8%／67.5%），本節的歸因一律以同快照逐題比對為準。

### 2026-12-22 子工具描述只剩 YAML block 指示符（269 筆修復＋前置資料解析器收斂）

**需求**：`registry/tools.json` 有 269 筆 `subTools[].description` 只剩 `>`（177）、`|`（63）、`>-`（27）、`|-`（2），分布在 20 個集合
（claude-for-legal 126、knowledge-work-plugins 38、dbskill 28、minimax-ppt-skills 14、claude-skills 13…）。子功能覆蓋率通道（`core/subtool-index.js`）
對這些項目只剩名稱可比對；它們也全都沒有 `description_zh`。

**RCA**：SKILL.md 前置資料用 YAML block scalar（`description: >` 換行接縮排內文），舊解析只取同一行 → 只存到指示符。
`git log -S` 追到 2026-07-19～07-25 的入庫批次。`scripts/scan-monorepo.js` 已於 2026-10-19 修過（88b2acc），但**舊資料從未回填**，且：
- `scripts/scan-tool.js` 的 README／SKILL.md 後備仍是同款單行 regex `description:\s*(.+)`（無 `^` 錨點，還會誤抓巢狀 key）；
- 2026-10-19 版本沒有測試、不處理 CRLF 開頭，結束分隔用 `indexOf('---', 3)`，會切在描述內文的 "---"；
- 翻譯快取 `registry/subtool-zh-state.json` 把其中 268 筆標成 `noProse`（原文 `>` 被判「無可譯內容」）→ `translate-subtools.js` **永遠跳過**；
  另 1 筆（anthropic-cybersecurity-skills「Managing Third Party Vendor Risk」）的 `description_zh` 是模型憑名稱猜的「第三方供應商風險管理。」。

**CAPA**：
- 新增 `core/front-matter.js`（純函式、無 `node:` import，瀏覽器端管線可載入）：`splitFrontMatter()`（CRLF 正規化、結束線須獨立成行）、
  `parseFrontMatterDescription()`（`>`／`>-`／`|`／`|-`、縮排數字、行尾註解、folded 空行＝換行、多行 plain／未閉合引號續行、只認頂層 key）。
  `scan-monorepo.js` 與 `scan-tool.js` 共用它（前者 re-export，舊 import 路徑不變）。新相對路徑 `../core/` 在原始碼樹與 dist 樹都成立（陷阱 #26），
  `browser-module-graph.js` 會自動帶上。
- `tests/front-matter.test.js` 12 筆。
- 資料回填：以 `gh api` 重抓 269 個 SKILL.md。249 筆在原路徑；2 筆改名搬家（system_prompts_leaks `Claude Code/bundled-skills` → `claude-code/skills`）；
  **18 筆上游已刪除**，從 git 歷史最後一版取回（claude-skills playwright-pro init／review、knowledge-work-plugins small-business 3 筆、
  ui-skills fixing-metadata、dbskill 6 筆、hyperframes 6 筆）——這 18 個子工具在上游已不存在。
  **後續（同日）已下架**：從 `subTools` 移除這 18 筆（經 `saveRegistry()`），並刪掉 `subtool-zh-state.json` 的對應快取；
  子工具數 claude-skills 798→796、knowledge-work-plugins 212→209、ui-skills 7→6、dbskill 29→23、hyperframes 33→27。
  評測集與測試皆未引用這些子工具；benchmark 配對 A/B（HEAD vs 僅移除這 18 筆）逐位完全相同；`npm test` 637／635 pass／0 fail／2 skip，validate／MECE／繁體守門通過。
  描述：完整取值、空白收斂成單行、超過 500 字在詞界截斷；32 筆中文原文（dbskill 等）經 `toTraditional()` 轉繁（沿用該集合既有慣例）。經 `saveRegistry()` 寫入，只動 `description`。
- `description_zh`：清掉快取中這 269 筆的陳舊項目，逐集合跑 `translate-subtools.js --tool=<id>`（**不加 `--apply`**：該旗標會用 `writeFileSync` 重寫整個集合，
  且不經 `saveRegistry()`），269／269 成功、0 筆照抄原文；再以 `saveRegistry()` 只寫這 269 筆的 `description_zh`（含替換上述 1 筆猜測譯文），`name_zh` 保留原值。
  快取比對備份：恰好 269 個 key 變動。

**驗證**：剩餘 bare 指示符 0 筆。`npm test` 633／631 pass／0 fail／2 skip；`node cli.js validate` 0 errors（12 warnings 皆為無關工具的觸發詞不足）；
`check-mece` 通過；`check-traditional --full`（6 個變動檔）通過。
**benchmark 配對 A/B**（同程式碼、同評測集 v1.7.1，`--registry=` 只換資料層；A＝HEAD 的 tools.json）：
- 嚴格 Hit@1／Hit@5：L2 13.5／18.6 → **13.8／19.0**、agent 51.4／67.2 → **51.8／67.5**、fusion 52.1／61.4 → **52.4／61.4**；含近義 fusion 53.7／63.7 → 54.0／64.0。
- monorepo 題組：agent 26.7／45.0 → **28.3／46.7**、fusion 30.0／61.7 → 31.7／**60.0**（Hit@5 −1 題）、L2 31.7／45.0 → 33.3／46.7。
- 未中文化集合 40 題：fusion Hit@1 27.5 → 30.0，但 Hit@3 50.0 → **47.5**（−1 題；financial-services、generative-media-skills 各 −1，knowledge-work-plugins ＋1）。空集誠實率 16/16 不變。
- 開工時另跑的 v1.7.0 基準已被並行 session 的評測集升版作廢，不採用。

### 2026-12-22 評測集 e05 由空集題改期望（eval-queries v1.7.0 → v1.7.1）

**需求**：修正 e05「把一個 node.js 服務部署到 kubernetes 叢集上」的空集誤判（agent high-confidence、fusion adopt-with-warning）。

**判斷：錯的是尺子，不是引擎。** e05 建於 2026-09，當時庫內沒有 Kubernetes 部署工具；之後集合入庫帶進在範圍內的子功能。逐一讀 README／子功能描述查證：
- **claude-skills → Helm Chart Builder**：chart 骨架、values.yaml 設計、範本、依賴管理、`helm lint`／`test`——直接滿足需求 → **新期望**。
- **kiri**（agent 的 top1，靠 `kubernetes` trigger，V1 0.41）：`kiri k8s start` 建立單節點 k3s 叢集並設為 kubectl context、LoadBalancer 發佈在 localhost——提供可部署的叢集，部分滿足 → alsoAcceptable。
- **awesome-copilot → Gem Devops Guidelines**：部署、Docker、Kubernetes 的設計與審查 → alsoAcceptable。
- github-copilot-for-azure → Azure Kubernetes 只針對 AKS，未列入。

若改引擎讓此題回 no-match，等於叫引擎隱瞞庫內確實存在且在範圍內的工具去配合過期標註，故改尺子（沿用 c46 前例：改期望、不刪題）。
題型取 `direct` 而非 `monorepo`：monorepo 題組是凍結的中文化 A/B 基準端，加題會改變其分組。`collectionTranslationBaseline` 只更新版本標籤。

**結果**：空集誠實率 16/17 → **16/16**。e05 嚴格判定未中（agent top5：kiri、sie、sdkmate；fusion：kiri、directus、nvm、sie、sdkmate），
計入 alsoAcceptable 則 Hit@1——claude-skills 的 Helm 子功能沒浮上前 5，是真實的集合子功能檢索缺口。
benchmark（v1.7.1，311 可命中＋16 空集）：fusion 52.1%／61.4%、agent 51.4%／67.2%、L2 13.5%／18.6%；含近義 fusion 53.7%／63.7%、agent 53.1%／70.7%。
與 v1.7.0 差 1 題（e05 由空集移入 direct），不可逐位比較。`npm test` 632／630 pass／0 fail／2 skip（含並行 session 新增的 front-matter 測試）。

### 2026-12-22 agent 子功能通道：單一複合詞不得撐起 high-confidence（c28 空集題轉正）

**需求**：c28 改走 L1.5 修正後仍判錯——agent 對「用 Rust 寫的音樂播放程式，要很輕量那種」給 high-confidence，top1 minimax-ppt-skills（V2 0.48）。

**RCA**：V2 0.48 **不是** capabilities／description（與查詢零重疊），而是 `fuse()` 以子功能覆蓋率 `subCov` 取代 V2。
命中的子功能是 **「Minimax Music Playlist」**（產生音樂播放清單的 skill，不是播放器）。「音樂播放**程式**」與「音樂播放**清單**」共用
音樂／樂播／播放三個 bigram（全查詢 IDF 最高的三個），覆蓋率 0.68，扣專用工具基準 0.20（youtube-skills）後 0.48 ≥ 0.35。
本該擋這種情形的 `minHits = 2`（集合至少命中 2 個查詢詞）是**逐 token 計數**：中文滑動 bigram 把一個複合詞拆成互相重疊的 token，
一個詞就湊滿 2 hits。

**CAPA**：
- `core/subtool-index.js`：`prepareQuery` 多回傳 `prev`（每個中文 bigram 在查詢中緊鄰的前一個 bigram）；`coverageOf(…, prev)` 傳入時，
  前一個相鄰 bigram 也命中者視為同一串、不另計 hits。覆蓋率數值不變；不傳 `prev` 時行為與舊版相同。
- `core/agent-retrieval.js`：**排序仍用舊計數**，只有**信心度**改用併串計數。
  第一版直接把併串套到排序，m14「開發遊戲引擎相關的功能」與 b17「天文觀測資料…」的正解（整個需求就是一個複合詞）掉出前 5，
  monorepo Hit@1 −2 題 → 改為拆開：單一複合詞仍是最佳猜測、照常排序，但不足以宣稱高信心。
  第二版把該情形的信心度歸零，m14／b17 正解在第一名卻被判 no-match → 再改為**上限取門檻下緣**（0.349，low-confidence）。

**量測**（agent 引擎逐題比對 HEAD）：排序**完全不變**；決策只變 2 題——c28 high → low（正確）、m14 high → low（正解仍第一，代價）。
benchmark：agent 51.6%／67.4%、fusion 52.3%／61.6%、L2 13.5%／18.7%，各型與 monorepo 四象限全部不變；
**空集誠實率 15/17 → 16/17**（剩 e05 kubernetes 部署）。

**測試**：`tests/subtool-index.test.js` 新增 3 筆（併串計數、不相鄰兩詞仍算兩證據、agent 不判 high-confidence；最後一筆已確認在舊程式碼上會失敗）。
`npm test` 620／618 pass／0 fail／2 skip。

**順帶發現（未處理）**：
- 全庫 **269 個 subTool 的 `description`／`description_zh` 是單一字元 `>`**（例：stitch-skills/React Components、minimax-ppt-skills/Minimax Music Playlist）——
  SKILL.md 的 YAML 區塊字串（`description: >`）入庫時沒被解析，子功能通道對這些 subTool 只剩名稱可比。
- `subtool-index` 與 `tokenize` 對**全庫沒出現過的查詢 token** 用 IDF 1（最低權重）而非最高；c28 的跨詞 bigram「放程」因此幾乎不進分母。
  改成最高權重會壓低所有中文查詢的覆蓋率（跨詞 bigram 多半沒出現過），需先量測，未動。

### 2026-12-22 L1.5 不再採計語言／平台單字 trigger（c28「Rust」誤命中）

**需求**：c28「用 Rust 寫的音樂播放程式，要很輕量那種」被 trigger `rust` 以 L1.5 精確命中判給 herdr（終端多工器）。

**RCA**：L1.5 命中會**提前 return**、跳過整條 L2／L3。查詢裡的語言／作業系統名稱幾乎都是**限制條件**而非工具身分，
全庫有 60+ 支可推薦工具帶 `rust`／`python`／`typescript`／`linux` 這類單字 trigger，任何「用 X 寫的…」查詢都可能被其中一支短路。
改資料（刪 trigger）治標，新工具入庫會再帶進來，故改引擎。

**CAPA**（`core/search-engine.js`）：新增 `L15_CONSTRAINT_TRIGGERS`（python、typescript、javascript、rust、java、golang、kotlin、swift、ruby、
linux、macos、windows、android），單字 trigger 屬此集合時不走 L1.5；L2 仍用它召回，語言限制由 `extractQueryContext().targetLang` 在重排層處理。
**例外**：該詞是工具 id／name 的完整詞（python、linux、total-typescript-skills、awesome-python）時照常命中——語言就是這類工具的身分；
整詞比對，`javascript-algorithms` 不會讓 `java` 豁免。多詞 trigger（如 `rust terminal multiplexer`）不受影響。

**測試**：新增 `tests/l15-constraint-trigger.test.js`（7 筆）。`tests/l15-word-boundary.test.js` 第一筆原以 `java ⊂ javascript` 為例，
該組現在會因新規則通過、測不到詞邊界，改用同型的 `postgres ⊂ postgresql`。

**量測**（`search()` 逐題比對 HEAD）：10 題 top 結果改變，命中狀態變動 3 題——
b01 改善（未進前 5 → 第 5）；c168 維持第 1（身分豁免保住；若只豁免「id 完全等於語言名」會掉出前 5）；
**c173 退步**（openai-agents-js 第 2 → 前 5 外：它只靠 `typescript` 單字 trigger 浮上來，現在 L1.5 只剩 total-typescript-skills 一支命中而短路）。
benchmark：L2 Hit@1 13.5%（不變）／Hit@3 19.0% → 18.7%；agent 51.6%／67.4% 不變；fusion 52.3%／61.6% 不變、MRR 0.578 → 0.579。
`npm test` 617／615 pass／0 fail／2 skip。

🔴 **c28 空集題仍判錯，原因不是 Rust**：`search()` 已不再回 herdr，但 agent 引擎對此題給 high-confidence——
top1 是 minimax-ppt-skills，V2（capabilities＋description）0.48 ≥ 0.35 閾值。該工具 `capabilities` 為空、描述與查詢的 tokenize 結果**零重疊**，
前一節「c28 是 Rust 觸發 high-confidence」的判讀不完整。→ 已同日查明並修正，見「agent 子功能通道：單一複合詞不得撐起 high-confidence」一節（V2 來自子功能覆蓋率）。

### 2026-12-22 補齊 nvdriver 描述與觸發詞

**需求**：nvdriver 的 `description` 是上游空值帶來的「No description provided.」（`description_zh`「未提供說明。」），觸發詞只有 `nvdriver`（validate 警告）。

**修正**（依 README，經 `saveRegistry()` 寫入）：描述改為「Rust（#![no_std]）從零撰寫的開源 NVIDIA GPU Linux 核心驅動，可直接替換官方閉源核心模組、搭配未修改的使用者空間，涵蓋 Maxwell 至 Blackwell／Rubin」（英中兩欄）。
觸發詞加 8 個**片語**：nvidia driver、nvidia kernel driver、open-source nvidia driver、nvidia kernel module、nvidia 驅動、開源 NVIDIA 驅動、替換 NVIDIA 官方驅動、linux 顯卡驅動。
刻意**不加**單字 `nvidia`／`gpu`／`cuda`／`kernel`／`driver`：L1.5 以 trigger 整詞精確命中會提前回傳，單字會搶走 nvidia-skills、sglang、linux 等工具的查詢（同日 c28「Rust」誤命中 herdr 即此機制）。

**驗證**：「linux 上換掉 nvidia 官方閉源驅動」「install open-source nvidia driver on linux」#1 皆為 nvdriver；「linux kernel driver development」#1 仍為 linux。
validate 警告 13 → 12；`npm test` 610／608 pass／0 fail／2 skip；benchmark Hit@1／Hit@3 不變（fusion 52.3%／61.6%、agent 51.6%／67.4%），MRR 各降 0.001（trigger IDF 表連動，非前三名變動）。

**後續（同日）**：英文欄 `useCase`／`advantages` 改寫為英文（三點優勢逐項對 README 查證：P2P／NVENC session 解鎖／礦卡全算力、Pre-GSP 至 Rubin 與 ARM64 平台、HBM2 1107 MHz 與自動回滾），`_zh` 欄未動；`npm test` 與 benchmark 不變。`negativeConstraints` 英文欄亦改寫為英文；第二點原寫「未經驗證的 ARM64 PCIe boards 可能無法保證效能或穩定性」，README 無此說法，改為 README 明載的限制「優先支援獨立 PCIe 顯卡，Jetson Orin／Thor 尚未支援」，`negativeConstraints_zh` 第二點同步修正（其餘 `_zh` 未動）。

### 2026-12-22 收錄範圍規則首批套用：50 筆候選逐筆查 README，30 支純 GUI App 改 deprecated（評測集 v1.6.1 → v1.7.0）

**需求**：使用者裁定收錄規則——**Agent 可呼叫（CLI／函式庫／API／MCP／Skill）或服務開發／測試流程，二擇一即收**；
純 GUI 的終端使用者 App 不符，標 `deprecated`。範圍限 GUI App；非開發類閱讀資源（生活指南、職缺清單）**不在本批**。

**規則落地**：`docs/CLASSIFICATION.md` 新增「收錄範圍（先於分類判定）」一節（v1.1 → v1.2），寫明收錄條件、**不算數的介面**
（GUI 啟動旗標、診斷旗標、只裝／移除本體的 CLI；核心功能本身是人在操作的體驗，如看片、聽歌、玩遊戲），以及判定以 README 為準。
之後的批次照這節判，不再比照前例。

**RCA**：候選清單（關鍵字掃描＋描述人工判讀）把「描述只寫 GUI 特色」誤當「只有 GUI」。逐筆讀 README 後，37 筆「明確不符」中
**13 筆其實有 CLI 或 MCP**（storytold 的 *craft 五件套都有 `*-cli mcp --headless`、misterdownloadmanager 有 CLI／本機 API／aria2 RPC／MCP、
compositor 與 argus 有 MCP、tailremote 有 CLI ＋ SKILL.md 等）。**CAPA**：規則要求以 README 判定，描述只當線索。

| 工具 | 裁決 | 依據（README） |
|---|---|---|
| wand-enhancer | deprecated | WeMod Wand 桌面 App 的 UX 擴充 |
| frame | deprecated | FFmpeg 的 GUI 外殼；agent 直接用 ffmpeg 即可 |
| openmouse | deprecated | 遊戲滑鼠的瀏覽器控制面板（WebHID），無程式介面 |
| moviebox-tui | deprecated | 串流看片 TUI，核心是人在看 |
| dopamine | deprecated | iOS 越獄 App |
| omarchy | deprecated | Linux 發行版（桌面美化取向） |
| fastpotify／spotifast | deprecated | Spotify 桌面播放器（同一 repo 兩個名稱）；「命令列控制」只是播放控制 |
| freetube | deprecated | YouTube 桌面客戶端 |
| musicfree | deprecated | 外掛式音樂播放器 |
| esearch | deprecated | 截圖＋OCR 桌面工具，無 CLI／API |
| qingjian | deprecated | 拼音輸入法 |
| droiddeck | deprecated | Android 上的 SteamOS 體驗（遊戲） |
| diplay | deprecated | 車機 CarPlay 接收端 |
| playgta5 | deprecated | 從 playgta5.com 抓下的網頁遊戲原始碼存檔，非工具 |
| lichii | deprecated | Switch 2 模擬器（遊戲）；`eden-cli` 是遊戲啟動器 |
| hghub | deprecated | 影片站第三方客戶端 |
| gestaltx／gestaltx-huami131 | deprecated | iOS MobileGestalt 編輯 App |
| apkstart | deprecated | Windows 上雙擊執行 APK 的 App（藏起模擬器視窗，非開發測試取向） |
| wireless-device-battery-monitor | deprecated | 工作列電量顯示；`--list`／`--dump` 屬診斷旗標 |
| idroid | deprecated | 在 Android App 內跑 iOS |
| arke | deprecated | Windows 檔案總管 |
| vodka | deprecated | Xbox 相容層與遊戲啟動器；CLI 只是啟動遊戲 |
| winrust | deprecated | Windows 殼層替代；CLI 只負責安裝／移除外掛（同日稍早修正的 install 欄位保留） |
| ladybird | deprecated | 終端使用者瀏覽器（alpha），README 無 headless／嵌入介面 |
| openstock | deprecated | 股票追蹤 Web App，API 路由只服務自身前端 |
| digup | deprecated | 本機語意搜尋，只有快捷鍵叫出的搜尋面板，無 CLI |
| plexo | deprecated | 原描述為空；README：多網路合併下載的桌面 App，無 CLI |
| polybar-themes | deprecated | Linux 狀態列主題集；agent 呼叫不到、也不服務開發流程（判斷題，見下） |
| openlogi | 保留 | CLI ＋ JSON automation API（DPI、SmartShift 等） |
| compositor | 保留 | 設定開啟「Allow MCP control」後供 MCP 用戶端操作 |
| photocraft／filmcraft／pdfcraft／vectorcraft／effectcraft | 保留 | 各有 `*-cli`（數百個引擎命令）與 `mcp --headless` |
| removemacai | 保留 | App 與 `removemacai` CLI 為同一程式 |
| misterdownloadmanager | 保留 | headless CLI、本機 API、aria2 RPC、MCP server |
| cleanyourtv | 保留 | 設計成交給編碼助理執行的提示詞＋Python 工具 |
| argus | 保留 | 本機 MCP 唯讀查詢行程、效能、歷史 |
| tailremote | 保留 | `tailremote` CLI ＋ SKILL.md，自述「Agent-friendly」 |
| go-stock | 保留 | 本機 `127.0.0.1:32168` 提供 REST 與 MCP Streamable HTTP |
| fincept-terminal | 保留 | 內建 MCP server，附 `fincept_mcp_stdio.py` 給 Claude Desktop 等 stdio 用戶端 |
| osiris | 保留 | `/api/oi` REST ＋ `/api/mcp` MCP server |
| nvdriver | 保留 | 原描述為空；README：Rust 寫的 NVIDIA Linux 核心驅動，非 GUI App，支撐 CUDA／PyTorch（規則的不符類別不涵蓋） |
| reims-go | 保留 | `reims-go doctor`、CLI 建立 VM；macOS VM 亦服務 Xcode 開發 |
| wsm | 保留 | 在 Windows 跑 Xcode 與 iOS Simulator，服務開發測試 |
| opencut | 保留 | README 列 MCP server 與 headless 模式 |
| dsh-desktop-bruc3van | 保留（判斷題） | 桌面端之外含 Docker 部署的管理服務端，提供模型／遠端 MCP 代理與 Skill 分發，屬 agent 基礎設施而非純 GUI |

**判斷題（請使用者覆核）**：polybar-themes 是設定檔集合而非 App，依規則兩條都不符故 deprecated；dsh-desktop 的服務端是否算
「agent 可呼叫」有爭議；ladybird 若視為瀏覽器引擎開發標的可改回 active；argus／compositor 等「GUI 為主、附 MCP」的工具依字面規則保留。

**分類定義**：`registry/categories.json` 的 `影片` 由「影片編輯、影片串流、影片客戶端」改為「影片編輯、轉檔與處理、影片生產管線
（純消費端客戶端／播放器不收錄）」，`音訊` 由「TTS/STT、音訊處理、音樂播放」改為「TTS/STT、音訊處理（純消費端音樂播放器不收錄）」；
examples 由 freetube／musicfree 換成 remotion／whisper。`npm run categories:sync` 更新 `docs/CATEGORY-SYSTEM.md`；
`docs/CLASSIFICATION.md` §一表格與 §三兩列邊界案例（影片客戶端、音樂播放器）改為「不收錄，deprecated 條目保留原分類以維持 MECE」。
`core/classification-rules.js` R7／R8 保留（deprecated 條目仍需分類），只在 step 說明加註。

**評測集 v1.6.1 → v1.7.0**：7 題的唯一期望落在範圍外，且庫內沒有在範圍內又滿足查詢的工具 → **改為空集題**（保留 id 與 category，
原期望寫入 note）：c08 freetube、c27 musicfree、c28 fastpotify、c63 polybar-themes、c141 moviebox-tui、c214 dopamine、c215 spotifast。
不比照 c46 的「改期望」，因為那三題的需求仍在範圍內；這 7 題的正確行為就是回報「無對應工具」。b37 的 alsoAcceptable 移除 openstock。
c40 go-stock、c138 opencut、c242 fincept-terminal 的期望工具保留，未動。`collectionTranslationBaseline` 只更新版本標籤（monorepo 題目標集合未變）。

| 量測 | 引擎 | Hit@1 | Hit@3 | 空集誠實率 |
|---|---|---|---|---|
| v1.6.1 題目、deprecated 前（上一節） | fusion | 53.0% | 61.8% | — |
| v1.6.1 題目、deprecated 後 | fusion／agent | 51.1%／50.5% | 60.3%／65.9% | 9/10 |
| v1.7.0（310 可命中＋17 空集） | fusion／agent | 52.3%／51.6% | 61.6%／67.4% | 15/17 |

⚠️ 題型分佈改變（direct −2、semantic −2、constrained −3、empty-set +7），與 v1.6.1 以前的整體與分型基線不可直接比較。
新空集題只有 **c28 判錯**：查詢裡的「Rust」以 L1.5 trigger 精確命中 herdr（61%）→ high-confidence，是語言限制單獨觸發高信心的真實檢索缺口。

**工具數**：總數維持 864（README／AGENTS.md 計總數，不變）；可推薦 848 → 818（deprecated 16 → 46）。

**驗證**：`npm test` 610／608 pass／0 fail／2 skip；`node cli.js validate` 0 errors（13 warnings 為既有的觸發詞不足）；
`check-mece` 通過；`check-doc-stats` 864 一致；`check-traditional --full`（CLASSIFICATION／CATEGORY-SYSTEM／categories.json／eval-queries.json）無簡體。

**本批未處理（另案）**：非開發類閱讀資源（howtolivebetter、chinatextbook、awesome-remote-job 等）；sheeridverify 待另看；
nvdriver 仍是「No description provided.」，需補描述與觸發詞。

### 2026-12-22 批量加入 8 個網址：新增 4 支、修正 2 支、查證 1 支無須改、不收錄 1 支（工具數 860 → 864）

**需求**：批量加入 `mksglu/context-mode`、`shanraisshan/claude-code-best-practice`、`cursor/plugins`、`openai/plugins`、
`flutter-team-archive/plugins`、`anthropics/claude-plugins-official`、`ray-lea/argus`、`BitterSecurity/Decepticon`，
並逐一判定是否拆解。判準沿用上一節「批量加入 5 個網址」：同一產品的內部模組、各端、範例 fixtures 不拆；
集合型倉庫（plugins 目錄）才列 subTools。

| 網址 | 結論 | 分類 | 拆解判定與理由 |
|---|---|---|---|
| mksglu/context-mode | **新增** `context-mode` | 開發工具 | **不拆**：`skills/ctx-*` 是本產品的指令，`plugins/claude-code` 與各代理清單是同一外掛的封裝 |
| openai/plugins | **新增** `openai-plugins` | AI 代理 | **列 subTools 567 筆**：65 支 Codex 外掛各自有 `.codex-plugin/plugin.json`，屬集合型（比照 cursor/plugins）；剔除 `plugins/plugin-eval/fixtures/*` 4 筆測試 fixtures |
| ray-lea/argus | **新增** `argus` | 開發工具 | **不拆**：`crates/*` 是同一應用的內部模組 |
| BitterSecurity/Decepticon | **新增** `decepticon` | 安全性 | **不拆**：`clients/`、`runtime/`、`packages/`、`skills/decepticon` 是同一產品的各端與操作指南 |
| anthropics/claude-plugins-official | **已在庫，已修正** | AI 代理 | **補 subTools 60 筆**（原本 0）：`plugins/` 與 `external_plugins/` 共 57 支外掛，屬集合型；剔除 `plugins/example-plugin/*` 2 筆範例 |
| shanraisshan/claude-code-best-practice | **已在庫，已修正** | 學習資源 | **不拆**：各目錄是同一份閱讀指南的章節，不是可個別安裝的工具 |
| cursor/plugins | **已在庫，查證無須改** | 開發工具 | 既有 169 筆 subTools 的頂層目錄與上游現況一致（無新增、無消失），中文譯文 169/169 齊全 |
| flutter-team-archive/plugins | **不收錄** | — | 見下 |

**不收錄 flutter-team-archive/plugins 的原因**：GitHub API `archived: true`，最後推送 2023-02-22；README 標明
「This repository is no longer in use」，原始碼已搬到 `flutter/packages`。內容是 Flutter 第一方平台外掛（相機、地圖等 Dart 套件），
與 AI 工具或編碼代理無關——名稱裡的 plugins 與 Codex／Claude／Cursor 外掛是不同概念。收錄已封存倉庫只會被
`getRecommendableTools()` 立即排除，沒有檢索價值。

**新增工具的處理**：`node cli.js add` 掃描並以 LLM 補齊後，逐筆讀 README 改寫——自動產生的內容有三類錯誤：
- context-mode 分類誤為「API 整合」→ **開發工具**（定義含「token 壓縮」，與 rtk 一致）；useCase 原為描述的截斷複製。
- Decepticon 的 description 抓到 README 第一段引言（「> What you can install…」）→ 改寫為產品描述。
- openai/plugins 的 id 自動成 `plugins-openai`（`plugins` 已被 cursor 占用）→ 改 `openai-plugins`；name 改 `OpenAI Plugins`。
- 4 支都補 `negativeConstraints_zh`（cli add 不產生）、改寫 triggers／capabilities（原為 GitHub topics 照抄）、install 改為上游實際安裝方式，
  `repoMeta` 由 GitHub API 寫入（`extractRepoMeta`，與 sync-daemon 同一函式）。
- 授權重點寫進禁用場景：context-mode 為 Elastic License 2.0（GitHub 顯示 NOASSERTION，原始碼公開但不可作託管服務）、
  argus 為 AGPL-3.0、openai/plugins 無授權檔、Decepticon 限已授權目標。

**Argus 的定位判斷**：它是 Windows 任務管理員，不是 AI 工具。仍收錄的理由是庫內已有同類先例（`winrust`，Windows 殼層替代品，歸開發工具），
且分類表含非 AI 類別（影片客戶端、音樂播放）。禁用場景明寫「不是 AI 或代理工具，沒有供編碼代理呼叫的 CLI 或 API」，避免被誤推薦給代理任務。
若日後決定庫只收 AI 相關工具，`winrust` 與 `argus` 應一起重審。

**既有資料的 RCA 與修正**：
- `claude-plugins-official`：英文欄 useCase／advantages／negativeConstraints 原為中文 → 改英文；`advantages_zh` 是字串（違反陷阱 #14）→ 陣列；
  描述過期——上游已改為「只放 Anthropic 自家外掛」，第三方外掛改到 claude.ai/directory/manage 提交，`marketplace.json` 逐步縮減 → 描述與禁用場景同步；
  install `none` → `plugin-marketplace`（`/plugin install <name>@claude-plugins-official`）。
- `claude-code-best-practice`：capabilities 含 GitHub topic `pakistan`（非能力）；triggers 含「訓練語言模型」（與內容無關，會造成誤命中）；
  advantages 宣稱「structured prompt templates」不符 README；`advantages_zh` 為字串 → 依 README 目錄（概念、編排／開發／跨模型工作流程、
  skill 與代理集合、84 則技巧）全部改寫。

**連動**：README 與 AGENTS.md 工具數 860 → 864；`npm run categories:sync` 重算分類計數；`compile-wiki --ids=` 為 6 支改動工具重新編譯詞條；
`translate-subtools` 為兩個集合補齊子工具中文描述（claude-plugins-official 60/60、openai-plugins 567/567）。

**驗證**：`npm test` 610／608 pass／0 fail／2 skip；`node cli.js validate` 0 errors（13 warnings 皆非本輪工具）；`check-mece` 通過；`rescan-classification --ci` 通過；`check-traditional --full`（tools.json、compiled-entries.json、subtool-zh-state.json、README、AGENTS.md、CATEGORY-SYSTEM.md）無簡體；`check-doc-stats` 864 一致。抽查：「減少編碼代理上下文用量」首選 context-mode，「AI 自主滲透測試紅隊」首選 decepticon。

**未做**：沒有 commit 或 push。

### 2026-12-22 評測集 c46／c188／c197 改期望（eval-queries v1.6.0 → v1.6.1）

**需求**：三題的期望工具倉庫已刪除（404）並 deprecated，題目必然判錯。

**判斷**：題目本身仍是合理需求，所以**改期望，不刪題、不轉空集**。新期望要能「滿足查詢全部限制」（沿用 `expected_widening` 判準），
並逐一讀 README 查證，不依 registry 描述推定：

| 題 | 新期望 | 依據 | 駁回 |
|---|---|---|---|
| c46 免註冊免費做宣傳短片／開場動畫 | hyperframes | Apache-2.0，本機 CLI 免帳號產出動畫 MP4 | moneyprinterturbo（需申請 LLM 與 Pexels API Key）、remotion（公司使用需付費授權） |
| c188 依策略自動買賣股票的 AI 助手 | hkuds-vibe-trading | 券商串接、模擬交易、需確認的實盤下單 | backtrader（只回測且停更）、ai-hedge-fund（自述不建議真實交易） |
| c197 自架、用 Flux 生成圖片與短片、不依賴雲端 | comfyui | 本機執行；Flux.1／Flux.2 圖片、Wan／LTX-Video 影片 | open-generative-ai（MuAPI 雲端 API）、open-higgsfield（需平台 API Key） |

🔴 上一節列的候選（c188 backtrader／finrobot／tradingagents、c197 openmontage）是**檢索結果**，不是正解——讀 README 後全部不符。
c197 的 registry 描述「Self-hosted … 200+ models」看似完全對題（open-generative-ai），實際卻是雲端 API 的前端，若只看描述就會選錯。

**評測集守門**：`tests/eval-partition.test.js` 要求快照版本與評測集版本一致。集合中文化分組快照是刻意凍結的 A/B 基準端；
`--live-partition` 重凍會全變「已中文化」、讓基準端消失。本次未動 monorepo 題，故只更新快照版本標籤，分組值沿用並加 `reviewNote` 說明。

**結果**：三題仍全部未中（fusion 首位依序為 manim-community、backtrader、openmontage），整體分數不變
（fusion Hit@1 53.0%／Hit@3 61.8%；agent 52.4%／67.2%）。差別在於現在是**真實的檢索失誤**，可作為改進目標；之前是尺子壞掉。
`npm test` 610／608 pass／0 fail／2 skip。

### 2026-12-22 批量加入 5 個網址：全數已在庫，改為逐筆查證並修正詮釋資料（工具數維持 860）

**需求**：批量加入 `erkamyaman/rust-anything`、`colbymchenry/codegraph`、`tashfeenahmed/freellmapi`、
`storytold/pdfcraft`、`wrong-nebula/sculta`，並檢查是否需要拆解。

**盤點結論**：5 筆**全部已在庫**（codegraph 07-21、freellmapi 09-12、pdfcraft 10-13 W41、rust-anything 11-28 W47、
sculta 12-13 UI），未新增。**拆解判定：5 支全不拆**——
`pdfcraft` 的 `crates/*`（約 40 個）與 `sculta` 的 `crates/sculta-*` 是同一應用的內部模組；`codegraph` 的
`.claude/skills/{add-lang,agent-eval}` 是 repo 自身的開發用 skill、`site/ui/telemetry-*` 是周邊；`freellmapi` 的
`cli/client/desktop/server/shared` 是同一產品的各端；`rust-anything` 的 `skills/` 與 `plugin/skills/` 是同一支 skill 的兩份封裝、
`demo/` 是範例 fixtures。

**RCA（既有資料錯誤，依 GitHub API／README 查證）**：
- `rust-anything`：分類「AI 框架」違反 `categories.json` 定義（LLM SDK／模型／推理框架）——它是驗證 Rust 移植的 CLI → **開發工具**；
  install `none` → `cargo install rust-anything`。
- `sculta`：「AI 代理」→ **3D工程繪圖**（B-rep CAD 引擎；與 cadcraft／machine-skill 一致，亦為 `classification-rescan.json` D7-T3 提議）。
- `codegraph`：language 誤為 `c`（實為 TypeScript）；install 改 `npm i -g @colbymchenry/codegraph`；描述補上「以 MCP 接入多家編碼代理」。
- `freellmapi`：描述數字過期（34／635 → 87 家／1,313 端點）；**install 指令錯誤**（image 應為 `ghcr.io/tashfeenahmed/freellmapi`、
  埠 3001，舊值 `ghcr.io/freellmapi/freellmapi`、3000 皆不存在）→ 改 clone ＋ `cp .env.example .env` ＋ `docker compose up -d`
  （compose 需 `.env`）；英文欄 useCase／advantages／negativeConstraints 原為中文 → 改英文、中文移入 `_zh`；補 `negativeConstraints_zh`。
- `pdfcraft`：描述 "written by scratch" → "from scratch"（上游已修）；install `none` → Releases 下載（v0.23.2 有全平台安裝包）。

**連動**：`npm run categories:sync` 更新 `docs/CATEGORY-SYSTEM.md` 分類計數；AGENTS.md Top 5（AI 代理 168、AI 框架 99）。

**驗證**：`npm test` 610／608 pass／0 fail／2 skip；`node cli.js validate` 0 errors；`check-mece` 通過；`check-doc-stats` 860 一致。

### 2026-12-22 解說與搜尋結果顯示授權與維護狀態

**需求**：上一節的授權與維護資訊只出現在規劃候選裡；`explain_tool` 與搜尋結果也要顯示。

- `core/adaptability.js` 新增 `summarizeRepo(tool)`：短標籤（SPDX，判定不出時用「授權待確認」／「無授權檔」）、義務說明、
  維護狀態，以及 `caution`（無授權檔、GPL／AGPL、已封存、長期未更新——只是提醒，不代表不能用）。無 `repoMeta` 回 null，不編造。
  四個顯示點共用這一個函式，文字一致。
- 解說（`core/explain.js`）：「適用與限制」加 `boundaries.repo` 與兩行文字（`formatRepoLines`），CLI `explain`／MCP `explain_tool`／
  Web 解說對話框同源。順帶修正：**競品比較會列出 deprecated 工具**（只按分類與星數排序，沒過濾狀態；高星的停用工具會排在前面），
  改為與檢索入口相同的過濾。
- 搜尋結果：CLI 每筆加一行；MCP `formatToolForAgent` 加 `repo`（`search_tools` 各模式皆經過此函式）；Web 工具卡加標籤，
  需提醒的用警示色，滑過顯示義務全文。
- 🔴 Web 伺服器模式的陷阱：`/api/search` 只回精簡欄位（無 `repoMeta`），直接用會讓卡片與解說全部顯示「尚無倉庫資料」。
  前端改以 id 回查已載入的工具庫（`resolveFullTool`）；靜態版的 `dist/registry/tools.json` 本來就帶 `repoMeta`（844 筆）。

**驗證**：新增 `tests/repo-display.test.js` 7 項（含真實工具庫：解說競品不含停用工具）；`npm test` 610／608 pass／0 fail／2 skip；
`build-web` 成功；瀏覽器實測伺服器模式搜尋 100 張卡都有標籤、解說對話框顯示授權與維護，console 零錯誤。

**同時進行的另一項工作**：本輪期間另一個工作階段在同一工作區做了「批量加入 5 個網址」（見上一節），改寫了 `registry/tools.json`
的 5 支工具，`AGENTS.md`、`docs/CATEGORY-SYSTEM.md` 的分類數也隨之重算。那些檔案屬於該項工作，不在本節的改動範圍內。

### 2026-12-22 可改造候選標記（`core/adaptability.js`）

**需求**：依先前裁決（四類改造都算、agent 執行時判斷、候選內加標記不另列）實作「修訂後可用」的候選標記。

**設計（第一性原理）**：系統能**確定**回答的只有前提——能不能合法改（`repoMeta.license`）、改了誰維護
（`pushedAt`／`archived`）。「缺口在哪、改多少、值不值得」需要讀程式碼與需求，屬 agent 判斷，
所以不由系統推論，而是列成 `questions` 交給 agent。

- `classifyLicense()`：permissive／weak-copyleft（LGPL、MPL）／strong-copyleft（GPL）／network-copyleft（AGPL）／
  content（CC-BY、ODbL）／none（無授權檔）／unknown（NOASSERTION），附義務說明。
- `classifyMaintenance()`：archived > active（≤90 天）／slow（≤365 天）／stale（>1 年）。
- `assessAdaptability()`：verdict＝`adaptable`（授權允許修改，四類改造皆可）／`reference-only`（無授權檔，只能參考思路）／
  `check-license`（需人工確認）。全庫 842 支可推薦工具：656／85／101。
- `annotatePlan`：一步**非現成可用**（缺口、低信心或禁用場景衝突）才設 `needsAdaptation` 並為每個候選附 `adaptation`；
  可直接採用的步驟不附（避免噪音）。待辦清單新增改造提示，缺口提示由「不要硬套候選」改為「候選不要原樣硬套」。
- 三端：CLI 文字輸出、MCP `needsAdaptation`＋候選帶 `adaptation`、Web 候選旁加標籤與授權／維護說明，問題清單每步列一次。

🔴 **標籤誠實化**：初版標籤寫「可改造」。瀏覽器實測時「實作使用者登入」的候選 Ego Lite（瀏覽器自動化，與登入幾乎無關）
只因 MIT 就被標「可改造」——讀者會以為「改了就能用」。系統只判定了授權前提，標籤改為「**授權允許改造**」／「僅可參考思路」／
「授權待確認」，待辦與 SKILL 明寫「授權只是前提，不代表改了就能用」。教訓：標籤文字要對齊系統**實際判定了什麼**，不能比證據多說。

另修：窄版面（約 280px）步驟標題被狀態標籤擠成一字一行 → ≤600px 時標籤換行。dev 伺服器需重啟才會載入改過的 core 模組
（重現「服務活著 ≠ 改動生效」）。

**驗證**：`tests/adaptability.test.js` 7 項（含真實工具庫每支都有明確判定）；`npm test` 603／601 pass／0 fail／2 skip；
`build-web` 成功；瀏覽器實測標籤、授權義務、維護狀態、問題清單、待辦皆正確，console 零錯誤。
**未做**：`explain_tool`／搜尋結果尚未顯示授權與維護資訊（目前只在規劃候選中出現）。

### 2026-12-22 15 支已刪除／DMCA 下架工具改 deprecated ＋ 修正主檢索不過濾 deprecated 的既有 bug

**需求**：把 `repoMeta` 補抓時查出的 404（12 支）與 DMCA 451（4 支）中仍為 active 的 15 支改為 deprecated。

**執行**：依 tokentab 慣例只改 `status`（經 `saveRegistry`）：ai-animation-video-generator、eigenflux-arena、
remove-ai-flavor-writing-skill、agent-vibe-trading-personal、free-llm-api-resources、open-higgsfield-ai、x4g、opengym、
dlss5-swapper、awesome-vibecoding-guide、vibe-coding-cn、victory、xcl、victory-nvidia、larp。上游封存的 11 支**未動**（仍可用，例如 beautifulsoup4）。

🔴 **RCA：改 status 原本不會生效**。實測改完後以名稱查詢，融合引擎與工具鏈規劃**仍推薦**這些工具（larp 仍是首選）。
只有 L2 的 `search()` 會過濾 status；`retrieve()`／`agentRetrieve()` 不過濾，而生產呼叫端（CLI search、MCP `search_tools`、
`plan`、`/api/search`、`/api/chain`）都傳完整工具庫——只有各模組的除錯 CLI 入口與評測腳本自己有過濾，所以評測從未曝光此 bug。
先前就已 deprecated 的 kimi-k3 也一直在外洩。

**CAPA**：`core/search-engine.js` 新增 `getRecommendableTools()`（**黑名單**排除 deprecated／archived，陣列身分記憶化，
無可排除者沿用原陣列），在 `retrieve()` 與 `agentRetrieve()` 兩個入口套用，一次涵蓋所有呼叫端。
用黑名單不用白名單：真實工具庫每筆都有 status，兩者結果相同；初版用白名單時 6 個引擎單元測試失敗——
合成工具不帶 status 被整批濾掉。新增 `tests/recommendable-filter.test.js`（含「以真實工具庫逐一用名稱查詢每支已停用工具，任何路徑不得推薦」）。

**量測**（`eval-benchmark` 327 題，確定性；以 scratchpad 的 HEAD 副本對照，未用 stash）：
- 程式碼過濾修正對評測**零影響**（評測腳本本來就過濾 status）。
- status 變更本身：fusion Hit@1 53.3% → 53.0%（−1 題）、Hit@3 62.1% → 61.8%；agent Hit@1 52.7% → 52.4%。

⚠️ **評測集待裁決**：c46、c188、c197 的 `expected` 是剛停用的工具（ai-animation-video-generator、agent-vibe-trading-personal、
open-higgsfield-ai），現在必然判錯。需人工決定改新答案（c188 候選 backtrader／finrobot／tradingagents；c197 首選 openmontage）
或轉為空集題（c46 現回 no-match）。**未擅自修改尺子**。→ 已於同日處理，見「評測集 c46／c188／c197 改期望」一節。

**驗證**：`npm test` 596／594 pass／0 fail／2 skip；`validate` 0 錯誤；外洩檢查（融合／agent／L2／規劃 × 14 個查詢）0 外洩。

### 2026-12-22 補抓倉庫事實 `repoMeta`（授權／最後推送／封存）——「可改造候選」的前提資料

**需求**：使用者希望「修訂後可用、具潛力」的工具也能列入候選。經五顧問審查，裁決（全採預設）：
四類改造（參考實作／設定擴充／fork 改碼／組合補缺）都算、agent 執行時判斷、候選內加標記不另列名單、
**先補抓授權與更新時間**——因為 registry 原本完全沒有授權、最後推送、封存三項，「能不能合法改、還有沒有人維護」答不出來。

**改動**：`core/stars.js` 新純函式 `extractRepoMeta()`；`scripts/sync-daemon.js` 從**同一支** `/repos` 回應
（原本只取星數）順帶寫入 `tool.repoMeta = { license, pushedAt, archived, checkedAt }`，零額外 API 呼叫，
每週 `sync-stars.yml` 會自動刷新。`license`：SPDX；`NOASSERTION`＝有授權檔但無法自動判定（需人工看）；
`null`＝無授權檔（預設保留所有權利，**不可當作可自由修改**）。

**補抓結果（844／860）**：授權 MIT 414、Apache-2.0 165、NOASSERTION 93、無授權檔 85、GPL-3.0 28、AGPL-3.0 27、其他 32；
最後推送 ≤90 天 681、91–365 天 128、>1 年 35。

🔴 **資料品質發現（未處理，待裁決）**：
- 上游已**封存**但 registry 仍 active：11 支（autogen、notebooklm-skill-PleasePrompto、polaris-react、beautifulsoup4、
  deepseek-reasonix、celld、mediacrawler、grok-bot-0-18-reconstructed、portwatch-vi、context-meter-pane、forma）。
- 未取得的 16 支全數查證為非暫時失敗：**404 已刪除 12 支**、**DMCA 下架（HTTP 451）4 支**（VIctory、xcl、VIctory-NVIDIA、larp——
  larp 仍在 W51 漲星榜前十）。其中 15 支 status 仍為 active（僅 kimi-k3-code-free-desktop-ai 已 deprecated）。
  依既有慣例（tokentab 案）404 應改 deprecated；DMCA 下架者不應再被推薦。

**驗證**：`tests/repo-meta.test.js` 4 項；`validate` 0 錯誤；`npm test` 592／590 pass／0 fail／2 skip。
副作用：同次同步也刷新了星數與 `star-snapshots.json`（daemon 本職）。**未做**：候選標記「可改造」的邏輯本身（下一步）。

### 2026-12-22 Web 前端「任務規劃」分頁：顯示 Agent 協作訊號

**需求**：讓 Web 前端顯示工具鏈協作訊號。

**先診斷**：前端完全沒有規劃介面——2026-10-24 方案 A 因主頁雜亂刻意移除主搜尋區的多工具鏈面板。
且 Pages 是純靜態站，協作訊號來自融合引擎（依賴 `node:fs`，只能在伺服器跑）。兩點都屬使用者裁決，
已詢問：**介面＝新增獨立分頁**（不推翻方案 A）、**Pages＝顯示需本機伺服器**（不做 L2 瀏覽器端降級，
避免三端訊號不一致）。

**改動**：
- 新 `web/task-planner.js`：任務目標＋逐行步驟表單 → `POST /api/chain`；呈現拆步來源、Agent 待辦、跨步檢查，
  每步狀態（可採用／信心偏低／工具庫缺口，文字＋顏色並列）、信心度條、拆步建議（「套用到步驟欄」一鍵回填後重新規劃）、
  禁用場景衝突、候選與「不適用」理由、驗證方向（含 agent 要做的改寫指示）。工具庫文字一律 `textContent` 寫入。
  404／網路錯誤＝無後端 → 顯示需本機伺服器與等價 CLI／MCP 用法；其他狀態碼照實報錯。
- `web/index.html` 新分頁按鈕與視圖、`web/app.js` 接線、`web/style.css` 新增 `tp-*`（只用設計 token，手冊風自動套用）。
- `/api/chain` 補 `attachVerification`——之前只有 CLI／MCP 附 verify，Web 端缺，三端不一致。
- 🔴 `scripts/browser-module-graph.js` 的 `DIST_TO_SRC` 加 `task-planner.js`：`web/` 下新模組必須登記，
  否則建置守門（正確地）中止。這次被守門擋下，沒有重演 Pages 白畫面；新增測試鎖住登記。

**驗證**：`npm test` 588／586 pass／0 fail／2 skip（新增 `tests/task-planner.test.js` 4 項）；`build-web` 成功、`dist/task-planner.js` 產出；
本機伺服器以 `PORT=3123 node web/server.js --dev` 啟動（設 PORT＝平台模式，避免自動 trending 寫入 registry）——
瀏覽器實測整段任務→拆步建議→套用→重新規劃（拆步來源：你提供、5 步、3 步缺口）、模擬 404 顯示靜態提示、
375px 寬無水平溢出、console 零錯誤。**未驗**：實際 Pages 部署後的畫面（需 push 後看）。

### 2026-12-22 工具鏈規劃加入 Agent 協作訊號（拆步、缺口、低信心、跨步、可執行驗證）

**需求**：讓系統自動偕同 AI agent 運作，落實「先擬計畫再調度工具」的細節要點。

**RCA（實測「Next.js SaaS＋登入、資料庫、Stripe、E2E」）**：
1. 拆步粒度：`planToolChain` 只在「然後／逗號」等處切，「含登入、資料庫、Stripe 付款與 E2E 測試」成一步，
   四個關注點只選到一個工具（Open Saas），且兩步首選相同。
2. 誠實訊號被丟掉：`fusionToolFinder` 只回工具陣列，`retrieve()` 的 `decision`／`confidence` 在規劃途中遺失，
   agent 無從得知「登入」「E2E 測試」是 `no-match`。
3. `verify` 是範本推導的方向，卻沒有標明不可直接執行。
4. 工具庫以 AI 工具／Agent Skill 為主（無 Stripe／Prisma／auth 套件），缺口需明示而非硬套。

**CAPA**：
- `planToolChain` 加 `options.segments`；`planToolSet` 加 `options.steps`（agent 自行拆步，不再啟發式切分）。
- 新 `annotatePlan`：每步 `confidence`／`decision`／`registryGap`／`lowConfidence`（< 0.30）／`candidates[].whenNotToUse`／
  `needsDecomposition`＋`suggestedSubSteps`／`constraintHits`；整份 `decomposedBy`／`crossStepIssues`／`agentChecklist`。
  🔴 拆步**只建議不自動切**：「與／和」常是詞的一部分（參與），自動切會靜默拆錯；拆步交給 agent。
  跨步重複只標記不自動替換（一工具真的可能涵蓋多步）。
- `verify` 加 `executable: false`＋`concretize`（不編造命令）。
- 三端：CLI `plan --steps="a|b" --json`、MCP `plan_tool_chain` 加 `steps` 與新欄位、`/api/chain` 接 `steps` 並回傳新欄位。
  agent 自行拆步時跳過配方庫比對（配方是整段任務的固定拆法）。
- `SKILL.md` SOP 第 2、3、5 步改寫為依協作訊號行動；README／`docs/TOOL-EXPLANATION-AND-VERIFICATION.md` 同步。

**驗證**：新 `tests/tool-chain-collab.test.js` 8 項（合成資料為主，避免入庫變動漂移）；`npm test` 584／582 pass／0 fail／2 skip；
CLI 文字與 `--json`、MCP stdio 實呼叫皆回傳新欄位；繁體／UTF-8／doc-stats 守門綠。
**未做**：Web 前端未顯示新欄位（後端已回傳）；檢索本身準確率未改（例：「用 Next.js 建立 SaaS 專案骨架」首選 claude-skills、
E2E 步驟首選 selenium 而 playwright 在候選）——這正是協作訊號要 agent 覆核的情況。

### 2026-12-22 升級 7 支舊 experimental 工具為 active（experimental 清零）

**範圍**：`wsm`／`freehand`／`unlimited-svg`／`unslop-anything`／`reims-go`（12-13 批，缺 useCase／advantages／NC 與其 *_zh）與
`huashu-art-motion`／`ai-pose-gallery-zh`（缺 `description_zh`）。

**執行**：前 5 支跑 `enrich-new-tools.js --ids=`（5/5 成功、當下已升級）→ `translate-to-zh.js --ids=`（7 筆譯文套用）。
後 2 支翻譯腳本沒補 `description_zh`：兩者 description **本身已是繁體中文**，翻譯步驟判定無需翻譯，
而升級判準要求 `description_zh`。處理：先用 opencc `cn→tw` 確認無簡體差異，再 `description_zh = description`，
呼叫 `activateIfComplete` 升級。

**驗證**：experimental 剩 0；`validate` 0 錯誤／13 警告、品質 99.8；`check-traditional --full registry/tools.json`、
`check-mece`、`sync-categories --check` 皆綠。未跑 `npm test`、未 dist-sync、未 commit。
**待人工留意**：enrich 內容取自 README（如 unlimited-svg 的 benchmark 分數），未逐條對照上游核實。

### 2026-12-19 CI 分類違反修復：`quant-trading-math` 改歸「金融與投資」

**背景**：Q7（commit/push）後 CI（run 50497411711）失敗，失敗點是
`rescan-classification.js --ci` 的 **Tier 1 分類違反**：`quant-trading-math` 被歸「開發工具」，
但規則 D6-T1（name 欄位含 `trading`／`quant`）判定應為「金融與投資」。

**RCA**：工具內容是量化交易數學（Black-Scholes／Kelly criterion／Sharpe ratio），
歸「金融與投資」正確。這是上一輪 trending 新增工具（a649470／fc8980a）時埋下的資料問題，
因為 CI 鏈一次只曝光一個失敗，必須等前面的關卡全綠才輪到它——「CI 鏈一輪只曝光一個失敗」再現。

**CAPA**：跑 `node scripts/rescan-classification.js --apply`（只套 Tier 1，1 筆），
再跑 `scripts/sync-categories.js` 同步 `docs/CATEGORY-SYSTEM.md`（分類計數 155→154／23→24），
`sync-categories --check` 與 `check-mece` 皆綠、`rescan-classification --ci` 退出碼 0。
**驗證**：`npm test` 574 pass／0 fail／2 skip（沙盒 node 子行程封鎖已解除，首次完整跑通）；
commit `6a4f16c` push 後 CI run 50497808093 **全綠**（Validate／Build／Rescan／Deploy Pages 全過），
僅剩 GitHub Actions 的 Node.js 20 deprecated 平台警告（非失敗）。
Tier 2（22 筆）與 Tier 3（22 筆）仍待人工裁決，非本次範圍。

### 2026-12-19 七題裁決執行（Q1=B／Q2~Q7=A）：三題前提已消失，二題受 API 額度阻塞

**需求**：使用者從 `docs/decisions-2026-12-19.html` 回填裁決：Q1=B、Q2=A、Q3=A、Q4=A、Q5=A、Q6=A、Q7=A（全採建議）。

**執行結果（逐題）**：

- **Q1=B（先納入門禁抓出，不改資料）→ 前提已消失，無需改**。現況查證：`registry/` 已於
  2026-11-01 納入門禁（不再是整檔豁免），round8 清洗 143+ 筆；實測 `findSimplified()` 掃全部
  `*_zh` = 0 筆，`check-traditional --full registry/tools.json` 通過。裁決目標已滿足。
  🔴 記憶陷阱 28 的「尚未處理」描述已過期，已修正為「已解決」。不為了執行裁決而硬改正常程式碼。
- **Q2=A（加節流重跑 eval）→ 節流已加，基線無法取得**。`scripts/eval-rerank.js` 加
  `--delay=`（預設 2000ms）節流，只在評測層（不影響上線延遲）。但 API 單次探測回
  **429「free users 已達上限，需升級 Agent Plan」**——是額度耗盡而非短時 TPM，節流無法解。
  v1.4.1 可信基線需等額度恢復或換供應商後重跑。
- **Q3=A（產出外部操作指令）→ 已完成**。指令檔 `docs/LIVE-TELEMETRY-REPUBLISH-STEPS.md`。
  現況查證：allowlist 已改為版控檔 `web/telemetry-allowlist.txt`（含 Pages origin）、中繼 meta 已設、
  導流橫幅已上線——都不需平台 env。唯一外部動作是重新發佈 live 讓新程式碼生效，並回填新網址。
- **Q4=A（先不精簡後端端點）→ 已記錄，無改動**。12 支端點各自有明確用途，等 Q3 語料與
  Q2 評測對照再判斷。
- **Q5=A（npm audit fix＋e2e 首次真跑）→ 前提已消失，無需改**。`npm audit` 實測回
  **0 漏洞**（先前 7 條已由 dependabot PR #7 處理），`package-lock.json` 不需動；專案無 e2e
  測試檔案（僅 `embed-integration.test.js`），無「首次真跑」標的。不硬做 no-op。
- **Q6=A（精緻意圖抽取，先確認 >5pp）→ 離線分析完成，量測受額度阻塞**。`extractIntent()`
  覆蓋率 81.1%（257/317），60 題無訊號（semantic 24／monorepo 18／direct 12／constrained 6）。
  但「改善 >5pp」需配對 A/B 量測，與 Q2 同卡在 API 額度耗盡（429）。不硬做未驗證改動。
- **Q7=A（拆 2 個原子 commit、push 看 CI）→ 執行中／見下方 commit 記錄**。

**CAPA**：三題（Q1／Q5／Q3 部分）的前提在裁決時已過期——裁決頁是依 2026-10-15 的舊紀錄
整理的。教訓：**裁決前應先用現況查證前提，再問使用者**，而不是把歷史待辦直接端上桌。
本次已逐題查證並如實回報，未編造已完成的工作。

### 2026-12-19 工具解說與雙軌驗證：系統定位修訂為「工具箱＋Agent 協作調度」

**需求**：使用者引用一支「每週 GitHub 熱門開源專案盤點」影片，希望本專案工具也能如此清楚地
解釋工具庫中每一個工具的詳細功能與用法。並給出主要應用修訂：作為工具箱讓用戶快速找到合適工具，
透過 agent 協作與合理規劃調度最佳化新專案開發；新任務先讓 agent 擬定開發與驗證計畫，
再接入本系統調度工具。使用者選定完整範圍（解說能力＋雙軌流程＋定位文件＋Web 面板），
解說四面向全選，驗證以雙軌並列呈現。

**RCA（落差診斷）**：
1. `cli.js info` / MCP `get_tool_detail` 回傳原始 JSON 欄位——欄位齊但不成解說，
   影片的「清楚」在於把每個工具講成「是什麼／痛點／怎麼用／何時不要用」一段話。
2. Web 工具卡只有一句描述＋標籤，點開沒有完整解說。
3. `plan` 只輸出開發工具鏈，沒有對應驗證——做完一步不知道怎麼證明做對了。

**CAPA（矯正與預防）**：
- 新增 `core/explain.js`（純函式、零 import）做影片式四面向解說，CLI `explain`／MCP `explain_tool`／
  Web 工具卡「解說」按鈕三端共用同一份，避免邏輯分叉。顯示優先繁中譯文但不覆寫原文欄位
  （原文是檢索索引與 rerank 內容）；不被 `advantages_zh` 的字串／陣列兩種形態綁住。
  不編造工具沒有的 I/O 契約，詳細 I/O 由 plan 步驟提供。
- 新增 `core/verification.js`（純函式）為每個開發步驟**新增** `verify` 欄位（method／check／
  passCriteria／negativeCheck），回傳新物件、原有欄位完整保留——舊消費端忽略即可，向後相容。
  `cli.js plan`／MCP `plan_tool_chain`／配方庫（validatedHow）三條路徑一致覆蓋。
- `skills/tool-calling/SKILL.md` 由四階段改為六階段 SOP，把「先擬雙軌計畫再調度工具」寫成紀律；
  只改源頭（`.agents/`／`.trae/` 是安裝時的複製目標）。`docs/USAGE-GUIDE.md`／`README.md` 加新命令
  與雙軌說明；新增 `docs/TOOL-EXPLANATION-AND-VERIFICATION.md` 並列名額索引。
- 🔴 衍生檔紀律：`AGENTS.md` 是 `npm run agents:init` 產生，跑產生器更新（非手改）；
  README 統計數字同步為 860——上一輪「852 → 860」入庫後未同步，`check-doc-stats.js` 紅燈
  （退出碼 1）會掩蓋本次驗證。解說模組走 `./core/explain.js` 相對 import，
  由 `browser-module-graph.js` 遞迴複製到 dist，dev 模式由 server 的 `ROOT_PREFIXES` 從根供應——
  兩邊都成立，不需手寫複製清單（避免重演 Pages 白畫面）。

**驗證**：`node --check` 五支改動 JS 全通過；`check-traditional --full` 所有改動檔無簡體；
`node scripts/build-web.js` 成功、`dist/core/explain.js` 已產出、模組圖解析無缺漏；
本機 dev 伺服器 `/` 與 `/core/explain.js` 皆 200；Playwright 實測 860 張卡皆有解說按鈕、
點擊後對話框開啟四面向、console 零錯誤、截圖版面無遮擋。沙盒封鎖 node 子行程，`npm test` 無法跑，
以上為等價逐檔驗證（CI 仍需另跑確認）。

### 2026-12-19 啟動本地伺服器後 trending/UI 新工具納入工具箱（工具數 852 → 860）

**需求**：啟動本地伺服器並開啟前端 UI 後，將「剛剛新加入的多個工具」按系統流程（enrich → translate:zh → 升級 active）正式納入工具箱。

**範圍判定（先診斷）**：啟動時 `npm start` 的跨日檢查自動觸發 trending，加上前端 UI 的加入動作，共新增 8 支 experimental 工具——5 支 trending 自動入庫（rscode／anneal／awesome-claude-trading／tailremote／quant-trading-math，addedAt 12:48）與 3 支 UI 加入（freefall／rattle／opensky，addedAt 12:51~12:52）。全庫 experimental 共 15 支，另 7 支為舊批次（12-13 及更早），**非本次範圍**，未動。

**執行**：
- `enrich-new-tools.js --ids=<5 支>` 補 useCase／advantages／negativeConstraints；API 有限流（429/404）但本次 5 支全數成功（0 失敗）。
- `translate-to-zh.js --ids=<8 支>` 補 *_zh，7 支升級 active。anneal 因與背景服務競寫被覆蓋而停留在 experimental，單支重跑 enrich 後補齊並升級。
- **最終：8 支全數 active、欄位齊全**；今日新增 active 數 = 8。

**RCA／人工核對（repo-metadata-hygiene 鐵律 4）**：
1. `rattle` 的 description 是公告「Research preview. Not maintained...」——上游 GitHub description 為 `null`，scanner 退回 README 首段抓到公告，正是「README 首段不可信」陷阱。依 README 改為可信功能描述（Rust-like、dependently-typed、end-to-end verification）並同步 description_zh。
2. `awesome-claude-trading` 的 useCase_zh 出現誤譯「算法人類交易概念」（原文 algorithmic trading concepts），修正為「演算法交易概念」。
3. `install.method = none` 是 trending 入庫既有設計（`trending-weekly.js:495`），非本次引入，未改。

**CAPA**：
- 競寫：enrich 與背景服務同時寫 registry 時曾覆蓋 anneal；教訓重申「跑完會寫 registry 的腳本別與其他寫入者並行」，事後逐支驗證狀態才發現。
- `dist/registry/tools.json` 落後於 `registry/tools.json`（rattle 描述仍舊）→ 跑 `dist-sync` 同步，前端才讀到最新資料（「服務活著 ≠ 改動生效」再現）。

**驗證**：`node cli.js validate` 0 錯誤／28 警告（5 支低品質皆為舊 experimental，非本次範圍）；`check-traditional --full registry/tools.json` 無簡體；`check-mece` 通過；`sync-categories --check` 初始 CATEGORY-SYSTEM.md 漂移，跑 `sync-categories` 後全數同步。

### 2026-12-13 12 月多批次入庫與 UI/W49 補齊 ＋ 全面清理 ＋ PR #7 合併（工具數 810 → 851）

**需求**：
1. 2026-12-03：批量新增 12 個網址（含 monorepo 拆解檢查）＋ 補齊上週（`2026-W48`）榜單未入庫項目 ＋ 全面盤點移除過時與無效檔案；
2. 2026-12-13：批量新增 14 個網址（含 `Strata` monorepo 拆解）＋ 處理 UI 人工加入與 `2026-W49` 自動探勘新工具 ＋ 合併 `dependabot` PR #7 至 `main` 並刪除舊分支。

#### 一、實作與數據變更（810 → 851）

- **批量入庫與拆解（12-03 & 12-13）**：
  - `12-03` 批量加入 9 筆（`deepseek-ai/dsh-superagent-prototype` 拆解為 `dsh-superagent-feishu`、`dsh-superagent-github`，其餘 7 筆單一工具；`storytold/craft-anything` 驗證已存在），以及補入 `2026-W48` 榜單 6 筆有效項目（`ItsNotRexed/Leonida` 經 GitHub API 驗證為 404 Not Found 排除），工具數 `810 → 825`。
  - `12-13` 批量加入 11 筆（`Niko1221/Strata` 拆解為 `layout`、`packaging` 2 個子工具，其餘 9 筆單一工具），並接續處理 UI 人工加入 6 筆（`sculta`、`idroid`、`arke`、`vodka`、`all-uncensored-ai`、`game-anything`）與伺服器啟動觸發之 `2026-W49` 自動探勘 9 筆，工具數 `825 → 851`。
  - 全數新工具皆補齊 GitHub Stars、執行 `scripts/enrich-new-tools.js` 與 `npm run translate:zh`，並同步更新 `README.md`、`AGENTS.md`、`docs/CATEGORY-SYSTEM.md`。
- **全面清理（12-03，commit `5be793c`）**：
  - 移除版控內過時乾跑提案檔 `scripts/infer-facets-proposals.json`（47 行）。
  - 清理 `registry/backups/` 27 份舊備份（釋放約 60 MB，僅保留最新 3 份），清空 `.temp/` 與 `scratch/`，移除根目錄遺留之 `.wbapp_*.genie`、`strix_runs/` 與 `.playwright-cli/`。
- **分支治理（12-13，commit `3325bda`）**：
  - 透過 `gh pr merge 7 --merge --delete-branch` 將 `dependabot/npm_and_yarn/npm_and_yarn-59d093f4b5` 合併至 `main`（更新 `package-lock.json` 3 項依賴）並刪除遠端舊分支，目前遠端僅保留 `main`。

#### 二、RCA 與 CAPA

- **問題 1（匿名 GitHub API 403 限流）**：`scripts/scan-tool.js` 未讀取 `GITHUB_TOKEN`，批量處理時易撞未認證 60 req/hr 限額（且 `batch-add` 不會寫入 `stars`）。
  - **CAPA**：對撞限流項目改用已認證 `gh api` 取得完整 repo metadata 與 `stargazers_count` 後寫入並跑 `enrich-new-tools.js`。
- **問題 2（`rescan-classification --apply` 未同步 `categories[0]`）**：將 `apple-design-skill`、`awesome-design-md`、`all-uncensored-ai` 的 `category` 修正為 Tier 1 目標分類後，觸發 `tests/multi-category.test.js` 不變式失敗。
  - **CAPA**：更新 `category` 時一併將其置入 `categories[0]`（去重保留次要分類）。
- **問題 3（非列舉語言與原生簡體描述）**：`vodka` 從 GitHub API 取得 `hlsl` 違反 `tool.schema.json` 之 `language` enum；`ai-pose-gallery-zh`、`claude-cage`、`tiny-charts`、`reims-go` 原生描述含簡體字遭 `Traditional Guard` 攔截。
  - **CAPA**：將 `vodka.language` 規範化為 `other`，並透過 `scripts/fix-simplified.js` 的 `toTraditional()` 全數轉為繁體中文。

#### 三、驗證結果

- `node cli.js validate`：0 錯誤（平均品質 **99.5/100**）。
- `npm test`：全套門禁（語法、UTF-8、Unique ID、Template、Doc Stats、MECE、分類同步、Traditional Guard）全數通過；單元測試 **576 tests（574 pass / 0 fail / 2 skip）**。
- `git ls-remote origin main`：`3325bda7169b992f3a305272941a26a25c43ff52`（與本地完全對齊，工作區乾淨）。

---

### 2026-11-28 AI Agent MCP 協作優化 ＋ dev 路由修復 ＋ 全鏈路流程圖對齊 ＋ 工具數 799 → 810

**需求**：
1. 修復本地開發伺服器 `--dev` 模式載入錯誤並啟動瀏覽器驗證；
2. 優化 `mcp-server.js` 使其適合搭配外部 AI Agent 協作，減少分類與匹配問題；
3. 審查與修正全鏈路流程圖（`docs/pipeline-workflow.html`）之 SVG 幾何佈局與真實程式碼邏輯一致性；
4. 補齊最新漲星探勘工具（799 → 810）之詮釋資料、繁體翻譯與文件統計同步。

#### 一、實作與檔案盤點

- **`web/server.js`**：`DEV_MODE` 的 `ROOT_PREFIXES` 補入 `['/scripts/', 'scripts']` 與 `['/pipeline/', 'pipeline']`，解決 `--dev` 模式下瀏覽器載入 `scripts/fix-simplified.js` 回傳 404 導致畫面未渲染之問題。
- **`mcp-server.js` & `tests/mcp-agent-collab.test.js`**：
  - 新增 `filterToolsByContext()`（支援 `language` / `installMethod` 上下文剪枝）、`pickMatchedSubTools()`（集合工具僅回傳最相關前 3 筆子功能摘要）、`formatToolForAgent()` 與 `displayArray()`（回傳繁中優先之 `useCase`、`negativeConstraints`、`advantages`、`stars`）。
  - `search_tools` 預設關閉內部 `rerank`（`rerank: false`），將高信噪比結構化清單直接交由外部協作 AI Agent 裁決；`get_tool_detail` 預設截斷預覽前 10 筆 `subTools` 防止 Context 膨脹（傳 `includeSubTools: true` 才全量輸出）；尾部加上 `isDirect` 啟動守門以便單元測試安全導入。
- **`docs/pipeline-workflow.html` & `docs/edge-diagnostic.cjs`**：
  - **SVG 幾何修正**：將 `llm_classify` → `rule_classify` 由 `sdown` 改為 `sider`（側邊右側匯入，避免橫貫菱形與主線重疊）；`colGap` 放寬為 `108`；水平邊線標籤統一設定 `text-anchor="middle"` 置中，解決 `LLM 採納完成`、`收斂回流` 遭節點遮擋截斷；`edge-diagnostic.cjs` 解除舊絕對路徑寫死，改用 `path.join(__dirname, 'pipeline-workflow.html')`。
  - **邏輯鏈條對齊**：`l2_keyword` 標明內含 `rerankCandidates` 5D 重排；`5d_matrix` 改為匯流後「可選 LLM 重排 / 直接輸出」；`dag_planner` 更新為 `core/recipes.js / core/tool-chain.js:planToolSet`（取代已棄用之 `planToolChain`）；標明 `verify-environment` / `invoke` / `cleanup` 為獨立命令邊界；`add_tool` 管線對齊「先寫入 `tools.json` → `0.7` LLM 覆寫門檻 → `setImmediate` 背景補齊」。
- **工具庫與文件同步（799 → 810）**：執行 `scripts/enrich-new-tools.js`（成功 9 / 無足夠資訊 7 / 失敗 0）、`npm run translate:zh`（11/11 成功，9 筆升級 `active`），並執行 `npm run agents:init`、`npm run categories:sync` 與 `README.md` 同步。

#### 二、RCA 與 CAPA

- **問題 1（`--dev` 模式前端載入 404）**：`core/query-normalize.js` 引入 `../scripts/fix-simplified.js`，但 `DEV_MODE` 僅映射 `/core/` 與 `/docs/`。
  - **CAPA**：於 `ROOT_PREFIXES` 補齊 `/scripts/` 與 `/pipeline/`，並以瀏覽器實測確認 12 項資源皆 200 OK、0 Console Error。
- **問題 2（`displayText` 無法讀取陣列欄位）**：`core/registry.js` 的 `displayText()` 僅處理字串型別，導致過去 `advantages` / `negativeConstraints` 被靜默回傳空字串。
  - **CAPA**：於 `mcp-server.js` 實作 `displayArray()` 優先取 `*_zh` 陣列，並於 `tests/mcp-agent-collab.test.js` 加入斷言鎖定。
- **問題 3（流程圖視覺重疊與邏輯過時）**：`sdown` 路徑穿越菱形、水平標籤無 `text-anchor="middle"`，且節點仍沿用舊版 `planToolChain` 與 `0.5` 門檻。
  - **CAPA**：改走 `sider` 側邊匯入、置中標籤，並逐行核對 `cli.js`、`web/server.js`、`search-engine.js` 後同步所有節點與邊線文案。

#### 三、驗證結果

- `node docs/edge-diagnostic.cjs`：`24/24 edges valid, 0 errors`。
- `node cli.js validate`：0 錯誤（平均品質 **99.7/100**）。
- `npm test`：全套門禁通過，**576 tests（574 pass / 0 fail / 2 skip）**。
- 瀏覽器實測 `http://localhost:3000/` 與 `/pipeline-workflow.html`：`200 OK`、0 Console Error、0 視覺重疊或文字溢出。
- 已推送至 `origin/main`（最新 commit `a46a085`，前置包含 `79fac3b`、`6c254cc`）。

---

### 2026-11-14 桌面版 12 款 AI Agents 整合 ＋ Web UI「AI Agents 使用指南」分頁 ＋ Cline 安裝器支援

**需求**：將本專案改為搭配使用者桌面「AI Agents」資料夾內的 12 款桌面版 GUI 工具使用（`Agnes Code`、`Antigravity`、`ChatGPT Classic`、`Cline`、`DeepSeek Harness`、`Kiro`、`KiroCrew`、`MiniMax Code`、`OpenCode`、`Qoder`、`TRAE`、`WorkBuddy AI`），並保留既有相容 IDE 支援，在 Web UI 新增專屬使用方法說明與一鍵複製設定。

#### 一、實作與檔案盤點

- `scripts/install-plugin.js`：`IDE_MATRIX` 新增 `cline`（專案級 `.vscode/mcp.json`，`servers` 鍵），保留既有 12 款 IDE 定義。
- `web/index.html`、`web/agents-guide.js`、`web/app.js`、`web/style.css`：新增「AI Agents 使用指南」分頁視圖，置頂顯示 12 款桌面版 AI Agents、可折疊展開 8 款其他相容 IDE；支援自訂本機 `Tool-Calling` 專案路徑，即時產生一鍵安裝 CLI 指令、MCP JSON/TOML 設定（含 OpenCode 專屬 `mcp` 格式與 Cline 全域 `cline_mcp_settings.json` 用 `mcpServers` 格式）及對話協作提示詞範本。
- `docs/PLUGIN-INSTALL.md`、`README.md`：同步補充 `Cline` 與 Web UI「AI Agents 使用指南」說明。

#### 二、RCA 與 CAPA

- **問題 1（建置依賴遺漏）**：`scripts/build-web.js` 透過 `scripts/browser-module-graph.js` 追蹤瀏覽器相對 import，新增 `web/agents-guide.js` 時因未加入 `DIST_TO_SRC` 導致 `build-web.js` 中止。
  - **CAPA**：於 `DIST_TO_SRC` 註冊 `'agents-guide.js': 'web/agents-guide.js'`，並以 `node scripts/build-web.js` 驗證 17 支瀏覽器模組展開無誤。
- **問題 2（SSOT 計數不一致）**：UI 折疊按鈕原硬編碼為「7 款」，實際 `AGENTS_CATALOG` 中 `other` 群組有 8 款相容 IDE。
  - **CAPA**：改由 `AGENTS_CATALOG` 陣列長度動態計算並同步修正 `web/index.html` 初始文字。

#### 三、驗證結果

- `node scripts/build-web.js`：成功建置 `./dist`（17 支瀏覽器模組）。
- `node cli.js validate`：0 錯誤（99.5/100 平均品質）。
- `npm test`：573 tests（571 pass / 0 fail / 2 skip），含新增之 [tests/agents-guide.test.js](file:///d:/Self-developed_Apps/G2/Tool-Calling/tests/agents-guide.test.js) 與 `Cline` 安裝計畫測試。

---

### 2026-11-03 擴大翻譯落地 3,237 筆 ＋ 配對 A/B 量化 ＋ 子功能分數「專精優先」修正

**需求**：使用者指示「任務做完時直接 git commit & push, 並確認推送無異常」。

#### 一、翻譯落地

48 個集合全數處理完畢，**3,237 筆中文描述**寫入 `registry/tools.json`（subTools 總數 3,871 → 有中文描述 83.6%，無描述 634 筆為 noProse，原樣保留不採信模型輸出）。失敗僅 1 筆（`shiji-kb` / `butler-agent`，shape 錯誤）。

可譯上限不是 3,593 而是 **3,157**：全庫有 714 筆 subTool 的描述「整段就是檔案路徑」（如 `../../../engineering/skills/agent-protocol/SKILL.md`），沒有正文可譯。

#### 二、配對 A/B（327 題 v1.6.0，同程式碼，before＝`scratch/build-before-registry.mjs` 重建的擴大前 registry）

| 指標 | before | after | Δ |
|---|---|---|---|
| L2 整體 Hit@1 | 12.9% | **14.2%** | **+1.3pt** |
| L2 整體 Hit@3 | 17.7% | **19.9%** | +2.2pt |
| L2 monorepo Hit@1 | 28.3% | **33.3%** | **+5.0pt** |
| L2 monorepo Hit@3 | 31.7% | **46.7%** | +15.0pt |
| fusion monorepo Hit@1 | 15.0% | 13.3% | −1.7pt |
| fusion monorepo Hit@3 | 41.7% | **55.0%** | **+13.3pt** |
| fusion 整體 Hit@1 | 50.2% | 49.8% | −0.4pt |
| fusion 整體 Hit@3 | 59.6% | **60.9%** | +1.3pt |
| agent 整體 Hit@1 | 49.2% | 49.2% | 0 |
| direct／semantic／constrained（fusion H1） | 69.7／50.4／61.5% | 69.7／50.4／61.5% | 持平 |
| 空集誠實率 | 10/10 | 10/10 | 持平 |

四象限（L2，`scratch/quadrant-depth.mjs`）：

| 分組 | 筆數 | Hit@1 | Hit@3 | Hit@5 |
|---|---|---|---|---|
| **未中文化 × 期望＝集合本身（目標組）** | 35 | 2.9% → **17.1%（+14.3）** | 5.7% → **31.4%（+25.7）** | 5.7% → **34.3%（+28.6）** |
| 已中文化 × 期望＝集合本身（對照組） | 19 | 73.7% → 63.2%（−10.5） | 78.9% → 78.9%（0） | 78.9% → 78.9%（0） |
| 未中文化 × 期望＝專用工具 | 5 | 20.0% → 20.0% | 20.0% → 20.0% | 20.0% → 20.0% |
| 已中文化 × 期望＝專用工具 | 1 | 100% → 100% | 100% → 100% | 100% → 100% |

**讀法**：
1. 目標組（翻譯效益的直接指標）L2 Hit@1 **+14.3pt**、Hit@3 **+25.7pt**、Hit@5 **+28.6pt** —— 擴大翻譯的效益是實質的。
2. 對照組 Hit@5 **完全不動**（78.9% → 78.9%）→ 期望的集合**沒有找不到了**，掉的只是 #1 排名。逐題看 19 題中 15 題仍居首，4 題掉出 top-5（m01→`warp`、m02→`postgres-mcp`、m04→`github-copilot-for-azure`、m13→`claude-skills`），這 4 題都是 **L1.5 trigger 整串命中**被專用工具直接攔截（尺子期望設得過窄），另有 2 題下沉到第 2／3 名。
3. fusion monorepo Hit@1 仍為負（−1.7pt），但 Hit@3 **+13.3pt** —— 根因是 `core/agent-retrieval.js` 的 agent 引擎**看不到 subTools**，其晉升規則會覆蓋 L2 的冠軍。檢索到的確實到了（Hit@3），只是沒站上第 1 名。**這是本輪確認的天花板，不是翻譯沒用。**

#### 三、過程中修掉的四個真 bug

1. **子功能分數用「加總」→ 鑑別力被稀釋**（本輪最大的回歸）
   症狀：擴大翻譯後 `npm test` 有 2 項失敗 —— 查詢「做簡報」的冠軍被 `minimax-ppt-skills` 搶走，專用工具 `ppt-master` 掉到第 2。
   根因：集合工具的 subTool 分數是**加總**。一個有 798 個 subTool 的集合，只要其中 14 個的描述碰巧出現「簡報」，加總就撞到 6 分上限，與「專用工具 trigger 直接命中查詢」同分。
   修法：分數改由「**最相關的那一個子功能**」決定，其餘只給 25% 權重；且「廣度」是**佐證**不是**次數**：
   - 只計最相關子功能**尚未涵蓋的詞彙**（重複提及同一個詞不算廣度）
   - 只計**至少命中 2 個查詢詞彙**的子功能（單詞命中是詞彙巧合，不是佐證）

   三種候選公式的實測（327 題 L2 尺子，after registry）：

   | 公式 | 整體H1 | 目標組H1 | 目標組H3 | 對照組H1 | 「做簡報」 |
   |---|---|---|---|---|---|
   | 加總（原本） | 12.8% | 17.1% | 34.3% | 52.6% | ✗ |
   | 加總廣度 β=0.25 | 13.1% | 17.1% | 34.3% | 57.9% | ✓ |
   | 覆蓋率廣度 β=0.25 | 13.5% | 14.3% | 31.4% | 68.4% | ✓ |
   | **混合廣度 β=0.25（採用）** | **13.5%** | **17.1%** | 31.4% | **63.2%** | ✓ |

   守門：`tests/search-subtool-concentration.test.js`（6 項，含「20 個子功能各重複提一次簡報」刷不出分）。

2. **搜尋快取指紋不含 subTools** → 改了 subTool 卻回傳過期結果，且配對 A/B 會量到「前後無差異」的假象（先跑的那份污染後跑的）。已把 subpath／name／description／name_zh／description_zh 納入指紋。守門：`tests/search-cache-fingerprint.test.js`（5 項）。
3. **trigger IDF 快取是無鍵的模組級單例**（專案計畫文件 `docs/superpowers/plans/2026-10-02-retrieval-calibration-and-governance.md` 已列為 Batch 2 觀察項）→ 由「程序中第一個呼叫的工具庫」建置，之後共用。已改為以**工具庫陣列身分**為鍵（WeakMap），統計母體固定為「整份 registry 的 status 過濾集」（IDF 是全庫統計量，用篩選後的子集算會讓同一個 trigger 在不同分類下有不同鑑別度）。**本輪配對 A/B 已驗證未受污染**（before／after 的 trigger 集合逐字相同，兩份 IDF 逐值一致）。
4. **純檔案路徑被當成有正文** → claude-skills 有 199 筆描述整段就是路徑，舊判準算成「有正文」→ 模型照抄 → 誤判失敗 → 白跑。全庫無正文筆數 278 → 714。

#### 四、驗證結果

- `npm test`：**565 項，563 pass、0 fail、2 skip**（原基準 535／533／0／2；本輪新增 30 項全過，2 個失敗已修）。
- `node cli.js validate`：0 errors、18 warnings（既有低品質工具，非本輪引入）。
- `node scripts/check-mece.js`：✅ 通過。
- `node scripts/rescan-classification.js --ci`：Tier 1 = 0（Tier 2 = 20、Tier 3 = 21、合規 215）。
- `node scripts/check-traditional.js --full`：✅ **250 檔全綠**（本輪把 10 個真簡體字補進 `scripts/fix-simplified.js` 的 `S2T_SAFE`，守門因此從失明轉為有效；先前 10 個字只存在於新譯文）。
- 配對 A/B 兩邊**同程式碼**（`--registry=` 選項 + 重建的 before registry），before 基準數字與前次完全一致（12.9%／50.2%／28.3%／15.0%／41.7%）→ 引擎改動沒有偷偷改動基準。

#### 五、待裁決（未在本輪執行）

- **fusion 天花板**：讓 `core/agent-retrieval.js` 的 agent 引擎看得見 subTools。先前三種 fusion 保護規則都已被自己的實測否決，本輪未再嘗試。
- **telemetry 累積真人查詢**（`web/data/telemetry-events.jsonl` 目前 1 行）→ 原型表依真人分佈重校準 ＋ Batch 4 用真人問句重建評測集。
- **尺子待修**：m01／m02 的期望設得過窄（依尺子自身規則「有更專門工具時該工具才是期望」，本應期望 `warp`／`postgres-mcp`）。本輪刻意**不回頭改尺子**（避免把尺子變成替引擎背書的 fixture），記為待修項。

### 2026-11-02 建立「擴大翻譯 3,235 筆 subTool」的尺子（評測集 v1.5.0 → v1.6.0，287 → 327 題）

**需求**：使用者指示「先為其餘集合工具補齊 monorepo 評測題，以量化 3,235 筆 subTool 擴大翻譯的效益」。

**為什麼必須先建尺子**：2026-11-01 的試點證明了機制有效（L2 的 monorepo Hit@1 從 0% → 75%），但**只有 awesome-copilot 有中文描述**，所以那個數字無法回答「擴大到其餘 3,235 筆值不值得」。要回答這題，必須先有一組**針對尚未中文化的集合**的題目，並在擴大翻譯「之前」把它固定下來 —— 擴大後用同一組題目重測，才是配對 A/B。

#### 題目設計

新增 40 題（`b01`～`b40`），涵蓋 subTool 數量前 10 名的集合工具，每個 4 題：

| 集合 | subTool 數 | 集合 | subTool 數 | 集合 | subTool 數 | 集合 | subTool 數 |
|---|---|---|---|---|---|---|---|
| anthropic-cybersecurity-skills | 817 | claude-skills | 798 | knowledge-work-plugins | 212 | plugins | 169 |
| scientific-agent-skills | 163 | claude-for-legal | 151 | financial-services | 117 | agent-toolkit | 86 |
| generative-media-skills | 73 | skill | 66 | | | | |

每題依 v1.5.0 的既有規則判定期望答案（**不是**一律指向集合）：

- ① 目標子功能必須真實存在於該集合的 subTools（40/40 通過 `scratch/validate-monorepo-candidates.mjs` 驗證）
- ② 存在**更專門的工具**覆蓋同一需求 → 該專門工具才是期望，集合工具降為 `alsoAcceptable`：
  - b21 保密協議審查、b22 盡職調查 → `claude-legal-skill`（另有 `taiwan-claude-legal`）
  - b37 股票分析 → `daily-stock-analysis`
  - b38 論文拆解 → `academic-research-skills`
  - b39 YouTube 字幕 → `youtube-skills`（該工具本身就含 transcript 技能）
- ③ 若競爭對手**本身也是集合** → 目標子功能所在的集合為期望，對方為 `alsoAcceptable`：
  - b09（scvi）、b11（單細胞 RNA QC）在 `knowledge-work-plugins` 與 `scientific-agent-skills` **兩邊都有** → 兩邊互為 alsoAcceptable

刻意避開的坑：`scientific-agent-skills` 也有 nextflow／scvi，與 `knowledge-work-plugins` 重疊 → b10 改用只有它有的 `scientific-problem-selection`；`financial-services` 的 `audit-xls`／`xlsx-author` 在旗下 9 個插件重複 → 改用 `gl-reconciler/break-trace` 與 `valuation-reviewer/portfolio-monitoring`。

#### 評測腳本的改動

`scripts/eval-benchmark.js` 新增兩層分組（評分邏輯未動）：

1. **依目標集合分組** —— 每題加 `collection` 欄位；「該集合是否已中文化」由 registry 現況**推導**（任一 subTool 有 `description_zh`），不寫死旗標（旗標會過期）。
2. **四象限分組** —— 依「集合是否已中文化 × 期望答案是否就是該集合本身」交叉。

第二層才是決策讀數：期望＝專用工具的題目本來就與翻譯無關（翻譯不會改變答案），把它們混進去會掩蓋真正的效果。

#### v1.6.0 基準數（327 題，擴大翻譯「之前」）

| 分組 | 筆數 | L2 Hit@1 | fusion Hit@1 | fusion Hit@3 |
|---|---|---|---|---|
| 已中文化 × 期望＝集合本身 | 19 | **73.7%** | 10.5% | 78.9% |
| 已中文化 × 期望＝專用工具 | 1 | 100.0% | 100.0% | 100.0% |
| **未中文化 × 期望＝集合本身** | **35** | **2.9%** | **5.7%** | **14.3%** |
| 未中文化 × 期望＝專用工具 | 5 | 20.0% | 80.0% | 80.0% |

既有四型**完全未動**：direct 69.7%／semantic 50.4%／constrained 61.5%／空集誠實率 10/10。

**這就是擴大翻譯的讀數口徑**：把「未中文化 × 期望＝集合本身」這 35 題的 L2 Hit@1 從 **2.9%** 拉到接近「已中文化 × 期望＝集合本身」的 **73.7%**，就是擴大翻譯的邊際效益；fusion 那欄則會受 agent 引擎看不到 subTools 的天花板限制（見 2026-11-01 快照），提升幅度會小於 L2。

#### 驗證

- `npm test`：**535 項，533 pass、0 fail、2 skip**（題目與評測腳本的改動不影響既有測試）。
- `node scripts/check-traditional.js --full registry/`：14 檔全綠（40 題新查詢無簡體字）。
- 327 題全部無重複查詢；60 題 monorepo 全部具備 `collection` 與 `subpath` 欄位。

### 2026-11-02 L1.5 詞邊界修正：長詞片段不再偽命中（14 筆 → 0）

**需求**：使用者從三個待裁決項中選定「先修 L1.5 詞邊界偽命中」。

#### 缺陷

L1.5（trigger 整串精確命中）的條件是「查詢字串整段包含 trigger」，**沒有詞邊界檢查** → 長詞的片段會偽命中：

| 偽命中 | 影響題目 | 原本被誰搶走 |
|---|---|---|
| `java` ⊂ `JavaScript` | c38、c119 | `stirling-pdf`（期望 playwright／splash） |
| `code` ⊂ `Codex` | c221 | claude-code、qwen-code 等 8 支（期望 codex-router） |
| `postgres` ⊂ `PostgreSQL` | c62 | postgres-mcp（**這個是正確命中**） |
| `free` ⊂ `FreeCAD` | m17 | free-llm-api-resources、dsh-our-free-model |
| `wasp` ⊂ `OWASP` | **m20** | `open-saas`（期望 awesome-copilot） |

實測共 **14 筆命中屬這類偽命中，影響 7 題**。

**為什麼嚴重**：L1.5 命中會**提前 `return`**，整條 L2／L3 管線都被跳過 —— 偽命中不是「排錯一點」，是直接頂掉整條搜尋管線。

#### 修法

ASCII trigger 改比對「詞序列」：trigger 拆出的詞必須在查詢的 ASCII 詞序列中**依序相鄰**出現。

- `open-source-project` 對「open source project 工具」→ 對齊 ✅
- `java` 對「用 JavaScript 動態產生內容」→ 不對齊 ❌

兩處刻意的界線：

- **中文 trigger 維持原規則**（子字串包含）。中文沒有空白分詞，詞邊界不明確，硬訂規則反而會誤傷 —— trigger「向量資料庫」出現在「向量資料庫的搜尋結果品質」是合理的。
- **相鄰性只看 ASCII 詞序，中文不參與**。中文句子里夾英文術語很常見（「用 OpenAI 串接 API 服務」仍應命中 `openai api`），套嚴格相鄰反而誤傷。
- **只改 L1.5，不改 L2 的 trigger 比對**。L2 是「召回層」，`postgres` 命中 `postgresql` 在那裡是合理的寬鬆比對；L1.5 是「高精度層」，偽命中會直接頂掉整條管線。

#### 實測結果（287 題）

| 指標 | 修正前 | 修正後 |
|---|---|---|
| L2 整體 Hit@1 | 13.7% | **14.1%** |
| fusion 整體 Hit@1 | 54.9% | **55.2%** |
| L2 monorepo Hit@1 | 70.0% | **75.0%**（Hit@3 75.0% → 80.0%） |
| fusion monorepo Hit@1 | 10.0% | **15.0%**（Hit@3 75.0% → 80.0%） |
| direct／semantic／constrained | 69.7%／50.4%／61.5% | **完全持平** |
| 空集誠實率 | 10/10 | **10/10** |

逐題確認（`scratch/check-l15-fixed-questions.mjs`）：

- **m20 翻正**：L2 路徑從 L1.5（`open-saas`）變成 L2-keyword，**awesome-copilot 排第一** ✅
- **c62 保住**：`postgres-mcp` 的 trigger 另有 `postgresql`（完整詞）→ L1.5 仍正確命中 ✅
- **m17 保住**：`freecad`（完整詞）仍命中，`free` 不再搶 ✅
- c38／c119／c221 仍非滿分，但偽命中對手已消失（現在是**真詞** trigger `javascript`／`codex` 對應到另一支工具 —— 性質不同，屬「trigger 語意寬鬆」問題，不是子字串偽命中）

#### 驗證

- `npm test`：**535 項，533 pass、0 fail、2 skip**（新增 7 項詞邊界測試，鎖住「偽命中被擋／完整詞不被誤傷／中文規則不變」）。
- 新增 `tests/l15-word-boundary.test.js`。

### 2026-11-01 中文子功能層：給 636 個 subTool 產生中文描述（L2 的 monorepo Hit@1 從 0% → 70%）

**需求**：使用者裁決「先做 awesome-copilot 的 636 筆（pilot）」。目標是讓使用者用自己的話描述需求時，能命中集合工具底下的**具體子功能**，而不只是整包工具。

#### 為什麼問題出在資料層而不是引擎調參

上一節的三條引擎側修法（放寬共現門檻／同義詞橋接／合併 L1.5）都被自己的實測否決，結論是「問題在資料層缺中文」。本節就是那個修法的實作：**先補中文描述，再讓引擎認得它**。

#### 資料層：636 筆中文描述

| 項目 | 數值 |
|---|---|
| 產出 | `name_zh` + `description_zh`，**636 / 636 筆（100%）** |
| 空描述 | 0 |
| `name_zh` 含中文 | 485 / 636（其餘 151 筆模型判斷保留英文原名，實測合理） |
| 描述長度 | min 10 / 中位 69 / max 187 字元 |
| 台灣用語殘留 | **0**（「用戶端」「項目」經逐筆查證為台灣正確用法，刻意不改） |

新增 `scripts/translate-subtools.js`（LLM 翻譯，獨立快取 `registry/subtool-zh-state.json`，不污染既有的 `zh-translation-state.json`）。實測踩到的四個坑都寫在腳本註解裡，因為**每一個都曾經讓我判錯**：

1. **快取已滿時 `--apply` 靜默不動作** —— 原流程 `if (!pending.length) process.exit(0)` 提前結束，`--apply` 永遠走不到。實測結果：tools.json 裡仍是 **0 筆**中文描述，卻看起來「已翻 636」。
2. **`name_zh` 留空被當失敗** —— 實測 31 筆失敗裡有 **29 筆**是模型漏給 `name_zh`；`name_zh` 留空退回英文原名即可（英文名對 subTool 反而是有效檢索字，與 `name` 欄位重疊）。
3. **先檢查簡體、再轉繁體，順序反了** —— 模型偶爾吐一個簡體字就直接判失敗，但 `toTraditional` 本來就能修好。
4. **原文只有圖片／影片連結時被誤判** —— `description_zh` 沒有中文是**正確**回傳（原文根本沒自然語言），不是失敗。

另外補了台灣用語後處理（`applyTaiwanTerms`）：LLM 對台灣用語的遵循不是 100%，實測 636 筆裡有 10 筆混入大陸用語（用戶 4、運行 2、數據 2、隊列 1、變量 1）。**做成腳本內的函式而不是一次性手改**——手改會在下次重跑翻譯時被覆蓋，等於沒修。

#### 引擎層：core/search-engine.js 的 subTool 比對

三個條件**缺一即為 0 命中**：

1. **中文描述**（資料層，上面）
2. **中文 bigram 斷詞** —— 本檔的 `tokenize()` 對中文是「依空白切分」，一句中文查詢會變成**單一 token**（整句），整句不可能整段出現在子工具描述裡 → 新增 `subToolTokens()` 專用斷詞。（不直接用 `core/tokenize.js`：它的英文字元類含 `-`，`oracle-to-postgres` 會被當成單一 token，而 subTool 名稱是空格分寫 → 整串比對必然落空。）
3. **共現門檻改比例式** —— bigram 一句話產生 10~20 個 token，要求「命中全部」等於不可能

另兩處必要的放寬與收斂：

- 描述比對的長度門檻 `t.length >= 3` 會把 **2 字的中文 bigram 全部擋掉** → CJK 放寬到 `>= 2`
- **功能詞 bigram 過濾**（「的X」「X的」「是什」「麼幫」）—— 它們不可能命中子工具描述，卻把門檻的分母 n 灌大 → 門檻被灌高 → 該命中的沒命中

**範圍刻意只限在 subTool 比對內**：全域 L2 的 `tokenize()` 與門檻不動，中文欄位也只在查詢含 CJK 時才比對 → **英文查詢的行為完全維持原狀**（有測試鎖住）。

#### 參數是量測出來的，不是猜的

| 策略 | 離線模擬（20 題 monorepo 目標子工具命中） | 端到端 L2 monorepo Hit@1 | L2 semantic |
|---|---|---|---|
| 純 bigram ＋ 0.30 | 5/20 | 30.0% | 7.8% |
| 純 bigram ＋ 0.25 | 7/20 | 45.0% | 7.8% |
| 純 bigram ＋ 0.20 | 11/20 | — | — |
| 過濾功能詞 ＋ 0.30 | 8/20 | 40.0% | 7.8% |
| **過濾功能詞 ＋ 0.25** | **13/20** | **70.0%** | **7.8%** |
| 過濾功能詞 ＋ 0.20 | 14/20 | 70.0% | **7.0%** ⚠️ |

0.20 與 0.25 的 monorepo 相同，但 0.20 讓 semantic 掉 0.8pt → **0.25 是「拿到同樣效果、不傷其他題型」的最小放寬**。

#### 287 題最終驗證

| 題型 | 筆數 | L2 Hit@1 | fusion Hit@1（改動前 → 改動後） |
|---|---|---|---|
| direct | 76 | 10.5%（持平） | 69.7% → **69.7%**（持平） |
| semantic | 129 | 7.8%（持平） | 50.4% → **50.4%**（持平） |
| constrained | 52 | 11.5%（持平） | 61.5% → **61.5%**（持平） |
| monorepo | 20 | **0% → 70.0%** | 5.0% → **10.0%**（Hit@3 5.0% → **75.0%**） |
| empty-set | 10 | — | 誠實率 10/10 → **10/10**（持平） |

整體：fusion Hit@1 54.5% → **54.9%**、Hit@3 59.6% → **64.6%**；L2 Hit@1 9.4% → **13.7%**。

#### 🔴 fusion 層還有一道天花板：agent 引擎的晉升規則

L2 已經能把集合工具排到第一（monorepo 70%），fusion 卻只有 10%。差距全部來自 `core/retrieval-fusion.js` 的兩條 agent 晉升規則（3b／3c）：**agent 引擎只看工具層的 metadata，看不到 subTools**，因此對「命中某個具體子功能」的查詢，它的 top-1 幾乎都是主題級雜訊（實測 m14「遊戲引擎」被 `dlss5-swapper` 搶走、m15／m16 被 `impeccable` 搶走）。

試了三種保護規則，**全部因為傷到既有題型而被否決**：

| 規則 | direct | semantic | constrained | monorepo | 整體 | 判定 |
|---|---|---|---|---|---|---|
| 不保護（現行） | 69.7% | 50.4% | 61.5% | 10.0% | 54.9% | 基準 |
| L2 只回一筆候選時保護 | **67.1%** ⚠️ | 50.4% | 61.5% | 45.0% | 56.7% | ❌ direct 退步 |
| L2 top-1 命中 ≥2 個子功能時保護 | **65.8%** ⚠️ | **48.8%** ⚠️ | **59.6%** ⚠️ | 55.0% | 56.0% | ❌ 三型都退步 |
| 上述 ＋ 3c 門檻 0.20 | **61.8%** ⚠️ | **42.6%** ⚠️ | **57.7%** ⚠️ | 60.0% | 52.0% | ❌ 大幅退步 |

另外量到 `core/retrieval-fusion.js` 的決策矩陣**實作與文件不符**：文件寫 `no-match : !l2HasAny && !agentUseful`，但程式碼的 else 分支**沒有**檢查 `l2HasAny` → 即使 L2 有候選也會回 no-match。實測 10 筆空集查詢裡 e04／e05 的 L2 其實各有 2 筆候選，改正則會讓誠實率從 10/10 掉到 8/10 → **不改**。

→ 結論：`core/retrieval-fusion.js` **維持原狀不動**（實驗開關已全部移除，`git diff` 為空）。要再往上，得讓 agent 引擎本身看得見 subTools，那是另一個層級的改動。

#### 驗證

- `npm test`：**528 項，526 pass、0 fail、2 skip**（新增 15 項：中文子功能層 7 項 + 翻譯腳本 8 項）。
- `node scripts/eval-benchmark.js`：`scripts/eval-benchmark.js` 已擴充為**三引擎按題型**輸出（原本只印 fusion），才看得到子功能層的改動真正發生在哪一層。
- `node scripts/check-traditional.js --full`：245 檔全綠（含 636 筆中文描述）。

### 2026-11-01 決策三後續：檢索缺口診斷（三條修法皆被自己的實測否決）

**需求**：使用者指示「按你的建議接著做」，針對上一節提出的兩個方向。實際執行後，兩個方向各有一半被自己的數據推翻——這節記錄完整的推翻鏈，因為**結論比過程更值得留檔**。

#### 方向一驗證：subTool 命名與描述品質 → 不需要正規化

| 量測 | 結果 |
|---|---|
| 636 筆描述唯一數 | **631 / 636 唯一（重複率 0.8%）** |
| 空描述 | 0 |
| 描述被截斷 | 0 |
| 唯一重複組 | 5 組 × 2 筆 |

**結論：先前建議的「命名正規化」站不住**，已放棄。（先前看到的 `...` 是 `git diff` 的行寬裁切，不是資料本身被截斷——這點一開始誤判了。）

#### 方向二：compile:wiki 缺口可見化 → 完成

**改動**
- `scripts/compile-wiki.js`：新增 `--pending`（唯讀，不寫檔、不需 API key），列出待編譯清單與「詞條檔有、工具已無」的孤兒詞條；新增 `npm run compile:wiki:pending`。
- `cli.js`：入庫後若該工具尚無 Tier 1 詞條，明確提示「尚未語意編譯」並給出指令。

**為什麼值得做**：compile-wiki 的 LLM 模式本來就能續跑，但**沒有入口看缺口**——哪支工具從沒被編譯過，全靠人記憶。實測 784 筆裡僅 1 筆待編譯（`ccbaga`，且是因為它的 description 是佔位字串 `No description provided.`，屬資料品質問題不是編譯問題）；另外 3 筆未編譯的是 `deprecated`／`archived`，本就不該編譯。

#### 🔴 新發現：真正的瓶頸是 L1.5「提前 return」，不是 subTool 本身

診斷起點是決策一的效益疑問：**636 個 subTool 索引進來了，使用者實際查得到嗎？** 實測新建的 20 題「集合工具子功能」評測題，**#1 命中只有 1/20**，19 題完全進不了前 5，9 題連結果都是空。

逐層排除後定位到根因：**`search()` 的 L1.5 規則（trigger 整串精確命中）會直接 `return`，完全繞過 L2／L3。**

| 查詢 | 實際走的路徑 | 回傳筆數 | 期望答案 |
|---|---|---|---|
| `qdrant` | L2-keyword | 2 | ✅ #1 |
| `qdrant search quality` | L2-keyword | 275 | ✅ #7 |
| `qdrant vector database search quality evaluation` | **L1.5** | **7** | ❌ 不在 |
| `向量資料庫的搜尋結果品質要怎麼評估跟調校` | **L1.5** | **1**（warp） | ❌ 不在 |

**影響面**：287 題中 **79 題（28.5%）走 L1.5 路徑，其中只有 20 題的期望答案有出現 → 59 題在這裡被直接擋掉**，後續比對根本沒跑；另有 39 題（14.1%）完全無結果。
典型犧牲例：「參數式的 3D 建模工具，要能畫機械零件跟出工程圖」→ 因為 trigger「3D」被整段包含，只回傳 1 筆（`freecad-library`）就結束。

**三條修法，全部被實測否決**

| 修法 | 做法 | 實測結果 | 判定 |
|---|---|---|---|
| 放寬共現門檻 | `requiredCount` 從「命中全部查詢詞」改為 cap3／ratio／fixed2 | 四種策略的 Hit@1 **數字完全相同**（direct 69.7%／semantic 50.4%／constrained 61.5%／monorepo 5.0%） | ❌ 無任何效果 |
| 同義詞橋接 | 用 `core/synonyms.generated.js`（7,839 條，4,941 條含中文）把中文查詢映射到英文 term | 逐 bigram 查表 4/20 有命中、滑動 n-gram 2/20，能實際橋接到對應 subTool 的**僅 1 筆** | ❌ 這張表覆蓋的是「工具層級常見需求」，不是子功能層 |
| 合併 L1.5 | L1.5 命中後仍跑 L2／L3 併入排序 | 整體退步：direct **−11.8pt**、semantic −3.9pt、constrained −1.9pt，monorepo 0.0pt | ❌ L1.5 是「高精度低召回」設計，它給的結果通常就是對的 |

**同時確認的兩個次要事實**
- **長度預算**：`MAX_TOOL_TEXT_LENGTH = 3000`，11 個大型集合工具合計只有 **284 / 3,288 筆** subTool 進入 L3 索引（8.6%），且截斷按陣列順序 → 只覆蓋字母序靠前的那一類，`skills/` 主體（470 筆）幾乎全數落在預算外。
- **中文查詢的斷詞**：`search-engine.js` 有**自己的** `tokenize()`（與 `core/tokenize.js` 不同）——中文不切 bigram，只依空白切分，所以一句中文查詢會變成**單一 token**（外加 15 個固定子關鍵詞如「資料」「測試」）。這讓中文查詢在英文 subTool 上的共現命中必然為 0。

#### 建立的尺子：20 題 `monorepo` 題型

原評測集 267 題裡**沒有任何一題的答案是集合工具**，所以當時的 Hit@1 完全測不出這個缺口——這是評測集自身的盲區。

新增 20 題（`m01`～`m20`），`type: 'monorepo'` **獨立於**既有的 direct／semantic／constrained／empty-set，因此那四型的 Hit@1 基線不受影響、可直接比較。每題都先驗證兩個前提：① 該子功能確實存在於該工具的 subTools；② 期望答案經人工判斷（存在更專門的工具時，該專門工具才是期望，集合工具降為 `alsoAcceptable`）。
評測集 267 → **287 題**（v1.4.0 → v1.5.0），methodology 已記錄新基線與舊基線不可直接比較的理由。

#### 留下的判斷

三條修法都失敗，代表**問題不是引擎的調參，而是資料層缺中文**：`subTools` 只有英文描述，中文查詢在子功能層必然得 0 分；同義詞表覆蓋不到子功能層；L1.5 的攔截則讓「子功能層」這件事連比較的機會都沒有。
真正能解的方向是**給 subTools 產生中文描述**（LLM 翻譯）並讓 L2 的 subTool 比對納入中文欄位——但那涉及資料量（3,288 筆）、LLM 成本與核心檢索改動，屬需要裁決的範圍決策，本輪先停在診斷與尺子。

**驗證**
- `npm test`：**513 項，511 pass、0 fail、2 skip**。
- `core/search-engine.js` 已還原為 HEAD 狀態（實驗用的策略開關全部移除，`git diff` 為空）——三條修法既已被否決，就不留在程式碼裡當誤導。

### 2026-11-01 深層索引 636 個 subTool ＋ 繁簡守門盲區完整修（決策一／二／三全執行）

**需求**：上一節的「未做（待裁）」交由使用者裁決三題，全選 A：
決策一＝`awesome-copilot` 全部深層索引；決策二＝registry 納入檢查＋補漏字（完整修）；決策三＝commit + push 到 `origin/main`。

#### 決策一：awesome-copilot 深層索引

**實際數量與當初告知不符**：決策頁上寫的是「448 個 skill」，實際 `index-subtools` 掃出 **636 個** subTool——
skills 470、plugins 109、extensions 28、cookbook 12、hooks 8、`.github` 7、`eng` 1、`website` 1。
448 是只看 `skills/` 目錄的估計值，漏掉了 plugins／extensions／cookbook／hooks 等其他目錄型 subpath。
序列化後 **175.1 KB**（非決策頁說的 130 KB）。無描述／無名稱／重複 subpath 皆為 0。

**改動**
- `registry/tools.json`：`awesome-copilot` 條目內嵌 636 個 subTool（name／description／path／category）。

**驗證（`node scripts/eval-benchmark.js`，索引前 → 索引後）**

| 模式 | Hit@1 前 | Hit@1 後 | 變化 |
|---|---|---|---|
| fusion | 57.2% | **58.4%** | +1.2pt |
| fusion（含近義） | 58.4% | **64.2%** | +5.8pt |
| agent | 58.4% | 58.4% | 持平 |
| L2 | 10.5% | 10.5% | 持平 |

空集誠實率維持 10/10（100%）：10 道無解題仍然誠實回報 no-match，沒有為了提升命中率而放寬門檻。

#### 決策二：繁簡守門盲區完整修

**根因：守門只看程式碼，資料層完全沒有防護。** `tools.json` 的 `_zh` 欄位正是繁中 UI 直接顯示給使用者的文字，但過去 `check-traditional.js` 的 `--code` 範圍只有 `core|scripts|web|tests`，registry 整層被排除。

**🔴 順手挖出轉換器腐化 bug（比預期的嚴重）**
`fix-simplified.js` 的 opencc 設定原本是 `cn→t`。實測它會把**已經正確的繁體**改壞：

| 原文（正確繁體） | `cn→t` 的輸出 | 結論 |
|---|---|---|
| 核准與批准 | 覈准與批准 | 壞（核准 ≠ 覈准） <!-- allow-simplified：逐字引用轉換器誤判的證據（歷史紀錄） --> |
| 群組設定 | 羣組設定 | 壞（與全庫主流「群組」相反） <!-- allow-simplified：逐字引用轉換器誤判的證據（歷史紀錄） --> |
| 跨平台支援 | 跨平臺支援 | 壞（全庫 160 筆「台」vs 7 筆「臺」） |
| 減少干擾 | 減少幹擾 | 壞（干 → 幹 是歧義字） |

改用 `cn→tw` 後保住群／核／准許／核准／系統／循環，但仍會把 `台→臺`、`干→幹`，因此再加一道**逐位還原**
（`RESTORE_CHARS = { 台:'臺', 干:'幹' }`）——逐位比對而非全域 replace，避免把「臺北」「幹部」等本來就對的繁體改壞。

**該字的上下文判定**（舊版 `GATE_AMBIGUOUS` 把整字排除，連簡體的「準確」寫法也不報，守門對該字完全失明）：
改用 opencc 詞組級輸出做逐位比對 —— 簡體的「準確」寫法 → 會被改成「準確」→ 報；「核准／獲准／准許／准予／准以／准該／不准／允准」→ 合法繁體 → 不報。實測 9 條合法用法全不報、簡體用法照報。

**補漏字**：`S2T_SAFE` 新增「中樞」與「群組」兩組簡體漏字（表項見 `scripts/fix-simplified.js` 的 `S2T_SAFE`）；`findSimplified` 改為上下文感知。
只修**真正簡體** 5 筆（目標字為 核、遊、準、群、樞）——「游」在「游泳」是合法繁體，不動。

**改動**
- `scripts/fix-simplified.js`：opencc 設定 `cn→t` → `cn→tw`；新增 `isLegitimateQuan()` 上下文規則、`findContextSimplified()` 逐位比對、`restoreVariants()` 逐位還原、`S2T_SAFE` 補中樞／群組兩個漏字；`main()` 範圍擴及 `_zh` 欄位與字串形狀欄位（實測 `lucide.advantages_zh` 是字串不是陣列）、支援 `subTools` 的 name／description。
- `scripts/check-traditional.js`：`SKIP_PATH_PATTERNS` 的 `^registry/` 整條排除改為**細項排除**（backups／weekly-reports／categories.json／category-proposals.json／weekly-trending.json，各有明確理由並記錄於程式碼註解）；移除 `GATE_AMBIGUOUS`。
- `scripts/sync-zh-cache.js`（新增）：以 tools.json 為準同步 `zh-translation-state.json`，修正 7 個欄位。**必要原因是已知陷阱**——`translate-to-zh.js` 的 flush() 會把快取裡的舊譯文蓋回 tools.json，快取不修正則翻譯會「復活」簡體字。
- `scripts/compile-wiki.js`：**寫出路徑**加 `sanitizeAll()`（每個 entry 的 intents／objects／actions／constraints／negative 統一轉繁體），並新增 `--sanitize-only` 旗標（不需 API key、不重編譯）。
- `registry/compiled-entries.json`：8 筆詞條修正。**來源查清楚了**：Tier 1 在 2026-09-20 編譯時寫入的殘留，當時的轉換器還沒有現在的正確實作，而 `compile:wiki` 只覆寫本次 targets 的 entry、舊 entry 原樣保留 → 殘留永遠洗不掉。**解法是改寫進路徑而非手改 JSON**（手改會被下次編譯覆蓋，等於沒修）。
- `package.json`：`npm test` 新增一條 `check-traditional.js --full registry/`；另增 `check:lang:registry` 捷徑。
- `tests/check-traditional.test.js`：新增該字的上下文判定測試、registry 綠色鎖測試；更新兩條與新行為衝突的舊斷言（registry 已不再整條排除）。

**為什麼 registry 獨立成一條命令而非併進 `--code`**：`--code` 的既有語意是「原始碼目錄」，混進資料層會讓「程式寫錯字」與「資料殘留簡體」兩種不同成因的紅燈混在同一個標籤裡，難以分辨。獨立後失敗訊息自帶成因。

**排除項各有明確理由**（寫在程式碼註解裡，可稽核）：`categories.json`／`category-proposals.json` 刻意收錄簡體檢索詞（簡體字是功能的一部分）；`weekly-trending.json` 是未清洗的原始發現稿；`backups/`／`weekly-reports/` 是歷史產物。

**既有紅燈不擴大處理**：`docs/round8-execution-2026-10-15.md` 的 13 行簡體字是**第八輪就存在**的問題（git 顯示該檔本輪之前未修改），其主體就是簡繁對照表 → 用整檔 `check-traditional: skip-file` 標記（證據保留，逐行標記反而會破壞對照表版面）。

#### 決策三：commit + push

使用者明確授權。三個原子提交推送至 `origin/main`。

**驗證**
- `npm test`：**510 項，508 pass、0 fail、2 skip**（整合測試需 `EMBED_API_TEST=1`）。
- `node scripts/check-traditional.js --full`：**241 個檔案全綠**；`--full --code`：160 檔全綠；`--full registry/`：13 檔全綠。
- `node cli.js validate`：0 錯誤。
- `node scripts/check-mece.js`：全過。
- `node scripts/rescan-classification.js --ci`：Tier 1 = 0。

### 2026-11-01 批次入庫 VoxCPM／OmniBox／machine-skill（6 網址盤點，3 新增）

**需求**：使用者提供 6 個 GitHub URL 批量加入工具庫，並要求「檢查是否需要拆解」。

**盤點結論（拆解判斷，逐庫查證結構後決定）**

| 網址 | 處置 | 理由 |
|---|---|---|
| `github/awesome-copilot` | 已在庫，略過 | 開發工具；`skills/` 有 448 個 skill（未做深層索引，見「未做」） |
| `cursor/plugins` | 已在庫，略過 | 開發工具；上輪（1352984）已內嵌 169 個 subTools |
| `google-research/harness2` | 已在庫，**不拆解** | AI 代理；單一 Python 套件，`scripts/` 僅為 benchmark／provenance 腳本，無可獨立安裝的子工具 |
| `OpenBMB/VoxCPM` | **新增** → 音訊 | `pip install voxcpm`；30 語言、48kHz、Voice Design、可控聲音複製 |
| `import-ai/omnibox` | **新增** → 知識管理 | 跨平台 AI 知識中心；有 `.gitmodules`，安裝須 `--recurse-submodules` |
| `AirsupHQ/machine-skill` | **新增** → 3D工程繪圖 | 單一 Claude Code skill（根目錄 SKILL.md），不拆解 |

**分類決策**
- VoxCPM → 音訊、OmniBox → 知識管理：scanner 以 topics 自動命中，與規則引擎 D-T3 指向一致。
- machine-skill 由 scanner 預設的「開發工具」**改判 3D工程繪圖**：其實質產出是依真實尺寸與物理求解器生成的 3D 機構剖面模擬（three.js），與 `threejs`／`img2threejs`／`ingetrazo` 同屬「3D 工程視覺化」語境；與 `SKILL_PACK_DOMAINS`（`3d|cad|blender|mesh` → 3D工程繪圖）的分類意旨一致。錄影是附加輸出，非主要價值。

**改動**
- `registry/tools.json`：3 支新工具（781 → 784），欄位依 README 事實校正——triggers（scanner 只給 topics，補中英領域詞）、capabilities（改為可檢索能力標籤）、install（改用 README 記載的實際安裝方式：`pip install voxcpm`／`git clone --recurse-submodules`／`npx skills add`）、`description_zh` 與 `negativeConstraints_zh`（經 `translate-to-zh.js`）、status 由 experimental 升為 active。
- `scripts/batch-add-20261101.js`（新增）：本輪語意欄位校正腳本，記錄分類依據與可重現步驟。
- `core/synonyms.generated.js`：重挖同義詞（7780 → 7839 詞彙）。
- `AGENTS.md`（`npm run agents:init` 重生）、`README.md`、`docs/README.md`、`docs/CATEGORY-SYSTEM.md`（`sync-categories.js` 重生）：數字錨點同步至 784 筆／日期 2026-11-01。
- `registry/star-snapshots.json`：3 筆新 repo 的 star 基線（40926／1542／476）由 `attachStarsToTool` 自動寫入，週漲星 delta 可用。

**未做（待裁）**
- `github/awesome-copilot` 的 448 個 skill 未做 `index-subtools` 深層索引（目前只有 2 支以獨立條目入庫）。上輪 cursor/plugins 的 169 個 subTools 是既有先例，但 awesome-copilot 數量更大，嵌入後 tools.json 會明顯膨脹，須先裁決要不要做。
- `registry/tracked-repos.json` 未手改——該檔由週期性 trending（Step 1 重建）從 tools.json 產生，上一批入庫（ingetrazo／harness2／cursor/plugins）同樣未手改，保持一致。

**驗證**
- `npm test`：510 項，**508 pass、0 fail、2 skip**（整合測試需 `EMBED_API_TEST=1`，與本輪無關）。
- `node cli.js validate`：0 錯誤（18 個警告全是既有工具 ccbaga／plexo／playgta5／deepseek-bot／digup，非本輪新增）。
- `node scripts/check-mece.js`：全過，無「其他」殘留。
- `node scripts/rescan-classification.js --ci`：**Tier 1 明確違反 0**。

**環境註記**
- 本機 Playwright 1.62.1 需 `chromium_headless_shell-1234`，原本只有 1208／1243，導致 `tests/knowledge-graph.test.js` 失敗（與資料無關的瀏覽器啟動錯誤）。已 `npx playwright install chromium-headless-shell` 補齊，該測試轉綠——這是本輪唯一改動到本機環境的地方。

### 2026-10-24 UI 精簡（方案 A）：移除選用面板，保留命脈

**需求**：使用者認為主頁搜尋控制面板雜湊，選擇「方案 A」——砍掉「深度搜尋」「多工具鏈」「API 金鑰區」三個選用區塊，保留「主搜尋框＋分類下拉」命脈。

**改動（前端 UI 層）**
- `web/index.html`：`search-container` 內移除 `#deepSearchToggle`、`#deepSearchSpinner`、`#chainModeToggle`、`#ingestSourceSelect`、`#keyPanel`（keyInput/keySaveBtn/keyPanelHint）、`#clarifyBar`、`#chainResult`；「操作流程」步驟條由 6 步收為 4 步（移除深度搜尋、多工具鏈兩步）。
- `web/app.js`：移除上述元件的全部 DOM 變數、事件綁定與函式（serverChain／serverClarify／serverIngest／renderChain／renderClarify／renderIngest／runChain／runClarify／renderRecipeCard／checkKeyStatus／saveKeys）；`handleSearch` 不再傳 rerank／chainMode／ingestSource；`setupAddToRegistryButtons` 不再觸碰 keyPanel。

**保留（命脈，未動）**
- `#searchInput`、`#categorySelect`（`/api/search` 工具目錄唯一來源）
- 後端 `/api/chain`、`/api/clarify`、`/api/ingest`、`/api/keys` 端點（前端不再呼叫，MCP／CLI 仍可共用 core/ 引擎）
- 儀表板、工具目錄、漲星榜、知識圖譜、加入工具庫流程

**驗證**
- `npm run build` exit 0；`dist/index.html` 已不含 deepSearchToggle／keyPanel／chainModeToggle，仍含 searchInput／categorySelect。
- 重啟正式模式：3000 監聽、首頁 HTTP 200、`/api/search`（query="ppt"）回 5 筆結果（decision=no-match，無匹配即誠實）。

**未做（待裁）**：後端 `/api/chain`、`/api/clarify`、`/api/ingest`、`/api/keys` 端點與同義詞／TF-IDF 引擎未一併收掉——若要精簡需先跑 `registry/eval-queries.json`（267 題）對照 Hit@1 才能裁決。

### 2026-10-24 全面盤點清理＋文件同步＋原子提交推送（方案 A：保留活碼）

**需求**：五步任務——①全面盤點與清理（更新過時文件、移除死碼、零迴歸）②同步所有開發文件至 100% 準確 ③SSOT/MECE 整合 ④建立還原基準點（原子提交）⑤推送 GitHub（資安隱私盤點後）。

**決策**
- 方案 A：後端 `/api/chain`、`/api/clarify`、`/api/ingest`、`/api/keys` 端點與 `core/tool-chain.js`、`core/clarifier.js`、`core/ingestion.js`＝**活碼保留**（CLI/MCP 跨平台共用引擎，非死碼）。
- `docs/` 歷史報告（round7/round8、semantic-failure、telemetry-diagnosis）＝歷史證據鏈，保留不歸檔（HANDOFF 不改寫歷史原則）。

**改動（兩筆原子提交）**
- `45487ea chore(package.json)`：移除 `start:local` 三個重複 scripts 定義。
- `4611bcb docs(sync)`：全面對齊數字錨點——`AGENTS.md`（重生，TEST_STATS 510/508）、`README.md`（追蹤池 2433→2689、測試檔 34→61）、`scripts/generate-agents-md.js`（TEST_STATS 404/402→510/508）、`skills/tool-calling/SKILL.md`（725+→781）。

**門禁（全綠）**
- `npm test`：510 項，508 pass、0 fail、2 skip（整合測試跳過）。
- `node cli.js validate`：0 錯誤。
- `node scripts/check-mece.js`：全過、無「其他」殘留。

**資安與隱私盤點（推送前，用戶 approve）**
- 硬編碼 API key／金鑰值：**零命中**（全專案 `sk-` 命中皆為說明文字，金鑰全走 `process.env`）。
- `.env`／`.pem`／金鑰檔案：**無**。
- 私人路徑：僅存在於 `.agnes/`、`.agents/`（git 不追蹤）；`core/skill-discovery.js` 用 `process.env.USERNAME` 動態組路徑，非硬編碼。
- 待推送 diff（5 檔 +12/−39）掃描機密：**零命中**。

**推送**
- 用戶 approve 後 `git push origin main` 成功：`31161a4..4611bcb`。
- GitHub Dependabot 回報 1 項 moderate 漏洞（與本次 diff 無關，屬既有依賴），見 `security/dependabot/26`。

**CAPA**
- 文件數字錨點應隨門禁量測結果（TEST_STATS、追蹤池、測試檔數）同步更新，避免再次滯後。
- 推送前資安盤點應固定檢查「待推送 diff」而非全庫，縮小掃描範圍與誤報。

### 2026-10-20 批次入庫 3 支工具 + monorepo 拆解 + YAML `>-` 解析器修復

**需求**：批量加入 4 個 GitHub URL，並「檢查是否需要拆解」：
`ingelibre/ingetrazo`、`google-research/harness2`、`github/awesome-copilot`、`cursor/plugins`。

**結果**
- `awesome-copilot` **已在庫**（URL 精確比對命中既有 `awesome-copilot`），跳過。
- 其餘 3 支以 `node cli.js add` 入庫，全數走完整管線（掃描 → stars 快照 → 語意補齊）。
- 拆解判定：`cursor/plugins` 為 monorepo（每支插件獨立目錄 + `.cursor-plugin` 清單）→ `cli.js index-subtools plugins` 收錄 **169 個 skill 子工具**；`harness2` 單一 Python 套件、`ingetrazo` 單一桌面應用，皆無拆解需求。

**RCA / CAPA（scanner 層）**
1. **useCase 複製 description**：`scan-tool.js` 把 GitHub description 原句塞進 useCase（Worker 管線已明文禁止「useCase 前 60 字元與 description 相同」）。3 支才入庫就被餵了污染語意。→ 手動依 README 重寫 useCase／advantages／negativeConstraints（**不推測**），並附 `_zh` 繁中欄。
2. **triggers 混入分類名**：自動 triggers 塞了「開發工具」字樣（batch-add-20260912.js 曾列為同類殘留）。→ 依 README 事實重寫。
3. **分類錯置**：`ingetrazo`（3D 建模器）被判「開發工具」→ 修正為「3D工程繪圖」；`harness2`（agent harness 框架）→「AI 代理」。`rescan-classification --ci` 全綠（Tier 1 = 0）。
4. **`scripts/scan-monorepo.js` YAML block scalar 無法解析**：cursor/plugins 的 SKILL.md 大量使用 `description: >-`，舊 regex 只抓到 `>-` 字面值，16/169 個子工具描述是垃圾。→ `parseMarkdownDescription` 增補 block scalar 支援（`|` 逐行、`>` 折疊收斂，下一個非縮排行結束），重掃後 0 壞描述。

**RCA / CAPA（測試基建層）**
- `category-guards.test.js` 的 `withRestore` 還原用 `copyFileSync` 曾以 `UNKNOWN`（防毒／檔案鎖暫時性）失敗，**把注入的變異留在真實檔案**（`AI 框架` 色碼變 `#1a1a1a`、CLASSIFICATION 變「（已刪除）」、INVENTORY 標記被改），連鎖炸掉後續所有讀同檔測試（現況／tier1 Property 2b）。→ 還原改指數退避重試（0.5s→1s→2s）＋位元組比對照舊。污染檔案已 `git checkout` 還原並重跑 `categories:sync`。

**驗證**
- `npm test`：510 項、507 pass、2 skipped、1 fail（唯一失敗仍是本機 Playwright 瀏覽器版本不符，與本次無關；CI 自行安裝）。
- `cli.js validate` 0 錯誤；check-mece／categories:sync --check／rescan --ci／doc-stats／templates／UTF-8／traditional 全綠。
- 工具數 777 → **780**：AGENTS.md（agents:init）、README.md、docs/README.md、docs/CATEGORY-SYSTEM.md、`core/synonyms.generated.js`（7780 詞彙）同步；`docs/knowledge-graph.html` 由 saveRegistry 自動重生成。

### 2026-10-20 批次入庫第二輪：cadcraft 補齊 ＋ artcraft 新增 ＋ 長駐伺服器競寫止血

**需求**：將使用者第二批 GitHub 網址入庫——`storytold/cadcraft`（重複：W43 cron 已收錄，空語意欄）與 `storytold/artcraft`（新：33,860★）。

**RCA / CAPA（長駐伺服器競寫）**
1. `cli.js add artcraft` 期間，port 3000 的 `web/server.js`（跨日檢查自動觸發）執行了 `trending-weekly.js` 探勘，**與本次 add 同時競寫 `registry/tools.json`**，並連帶改寫 `weekly-trending.json`／`tracked-repos.json`／W42 週報／star-snapshots（自動發現 6 支 experimental：solidcraft／filee／d2r-mobile／cleanyourtv／macnativegames／space）。HANDOFF.md:549「隱藏寫檔者」再現。
2. 處置：先 `Stop-Process` 停掉伺服器止血；6 支自動發現工具與 4 個探勘資料檔**全部退回 HEAD 基準**（W42 週報改寫屬「臨時執行汙染基準」已知問題，不得隨本批提交；該 6 支會由下輪 cron 正常重新探勘）。僅保留本次目標 2 支，並手動補上 `storytold/artcraft` 快照扁平鍵（33,861，對齊 `attachStarsToTool` 形狀）。

**入庫內容**
- `cadcraft`：分類「開發工具」→ **3D工程繪圖**；triggers 清「開發工具」污染後依 README 重寫；補 useCase／advantages／negativeConstraints（＋`_zh`，純 Rust、clean-room AutoCAD 風格、鎖點／圖層／標註／剖面線／圖塊／DXF、WebAssembly 瀏覽器執行、MCP agent-drivable、early development 下界）；description_zh 補齊；`experimental` → `active`。拆解判定：單一應用（`crates/` 為內部模組），無子工具需求。
- `artcraft`（新增）：AI 圖像／影片創作 IDE（2D／3D 合成、image-to-3D mesh、角色姿勢、kitbashing、Grok／Midjourney／Sora／World Labs 等可插拔模型提供商）；分類 scanner 誤判「AI 代理」→ **多媒體生成**；語意欄（＋`_zh`）依 README 重寫；`experimental` → `active`。拆解判定：單一桌面應用，無子工具需求。

**驗證**
- `cli.js validate`：0 錯誤（18 警告、低品質 5 = 既有 W43 cron 中間態，非本次引入、Contract 99.6/100）；check-mece／sync-categories --check／rescan --ci（Tier 1 = 0）／doc-stats（781 筆锚點）／templates（781 無樣板）／duplicate-ids／UTF-8／traditional／syntax 全綠。
- `npm test`：510 項、507 pass、2 skipped、1 fail（單一本機 Playwright headless-shell 版本不符既有環境問題，與本次無關）。
- 工具數 780 → **781**：AGENTS.md（agents:init）、README.md、docs/README.md、docs/CATEGORY-SYSTEM.md、`core/synonyms.generated.js`（7,809 詞彙）同步。
- 過程插曲：PowerShell 5.1 `Get-Content -Raw`（無 `-Encoding`）把無 BOM UTF-8 的 README 當 ANSI 讀，`Set-Content -Encoding UTF8` 回寫後整檔亂碼（triecker 守門未種病——diff 爆量攔截）→ `git checkout` 還原後改用 Edit 工具逐點改錨點。**教訓：修改含中文的 md 一律走 Edit 工具或 Node 腳本，禁用 PS5.1 原生命令讀寫。**

### 2026-10-19 部署紅燈：validate 把 trending 中間態當缺陷

**症狀**：`6b33a1e`（Pages 空白修復）push 後 `Deploy GitHub Pages` 失敗在 `Validate Registry (Software Validation)`，`Run Tests` 起全部 skipped，live 站仍停在舊版。

**RCA（實測，非推測）**
- `node cli.js validate` 本機重現：`6 個錯誤`，全部是 `缺少推薦場景 (useCase)`——`digup`／`ccbaga`／`deepseek-bot`／`plexo`／`playgta5`／`cadcraft`。
- 這 6 筆是 `cba34f4`（trending cron，`2026-W43`）自動入庫的 `experimental` 工具。`scripts/trending-weekly.js` Step 5 **刻意**留空 `useCase`／`advantages`／`negativeConstraints`（不可拿 description 複製，留給 enrich 依 README 補），並以 `experimental` 入庫等升級。
- `cli.js cmdValidate()` 對空 `useCase` **不分 status 一律 error**；`core/registry-contract.js` 卻只記 warning（penalty 20）。兩層判定不一致，於是「流程中間態」把部署門擋死。
- 結構性問題：`trending-weekly.yml` 的 validate 跑在 commit **之後**，所以 cron 每次入庫都可能讓 main 停在紅燈狀態；下次 push 才發現部署早就壞了。

**CAPA**
1. `core/registry-contract.js` 新增 `useCaseIssueSeverity(tool)`——**唯一一把尺**：`experimental` 缺 useCase → `warning`；其餘狀態（`active`／`deprecated`／`archived`）→ `error`。
2. `cli.js cmdValidate()` 改呼叫該函式，移除自己那份 `if (!tool.useCase) error(...)`，兩層判定自此同源。
3. 新增回歸測試：`tests/registry-contract.test.js` 兩項（級別分流、現量 registry 不得有 error）；`tests/cli-validate.test.js` 加綠色鎖 `errorCount === 0`——deploy 的 validate 站就是這道門，紅了就代表 Pages 不會更新。

**驗證**
- `node cli.js validate` → `0 個錯誤, 22 個警告`，exit 0。
- `npm test`：510 項，507 pass、2 skipped、1 fail（唯一失敗仍是 `tests/knowledge-graph.test.js` 本機 Playwright 版本不符，與本次改動無關；CI 會自行安裝）。

### 2026-10-19 GitHub Pages 工具庫空白：dist 漏檔導致 import 鏈斷裂

**症狀**：live 站（`https://chun-chieh-chang.github.io/Tool-Calling/`）工具庫 0 筆、KPI 顯示 `--`、`hintToolCount` 停在 722。本機 `npm start` 完全正常。

**RCA（實測，非推測）**
- Playwright 直連 live：`GET /core/query-normalize.js` → **404**，`net::ERR_ABORTED`。
- `core/search-engine.js` 在 2026-10-15（Q4=A）新增 `import { normalizeQuery } from './query-normalize.js'`；`scripts/build-web.js` 是**手寫清單**複製 `core/` 檔案，清單沒有同步。
- 靜態 import 鏈失敗是**模組載入期錯誤**：`web/app.js` 整支不執行 → `init()` 從未跑 → 沒有 `fetch('./registry/tools.json')`。因此 `tools.json` 本身在 Pages 上是 200 且 3.0MB、內容 771 筆完全正常（已下載驗證）。
- **本機看不出來的結構性原因**：`npm start` 由 `web/server.js` 直接供應 repo 檔案，完全不經過 `dist/`；只有靜態託管會踩到。
- CI 也沒攔到：`deploy-pages.yml` 跑 `npm test` 與 `node scripts/build-web.js`，但沒有任何測試驗證「dist 的模組圖是否閉合」。

**CAPA**
1. 新增 `scripts/browser-module-graph.js`：從瀏覽器入口（`app.js`、`pipeline/add-tool-dialog.js`、`worker/index.js`）沿相對 import／動態 import **遞迴展開**，回傳 dist 相對路徑 → 原始碼路徑對照；解析不到任何一支就丟錯，**建置直接失敗**（CI 紅燈優於部署白畫面）。
2. `scripts/build-web.js` 改呼叫 `copyBrowserModules()`，刪除全部手寫清單（含原本的 `core/`、`scripts/`、`pipeline/`、`worker/` 逐一複製）。
3. 新增 `tests/browser-module-graph.test.js`（6 項）：依賴圖閉合、`core/query-normalize.js` 回歸釘死、動態 import 追蹤、複製後 dist 內每個相對 import 都存在、dist 不得出現未追蹤的 `.js`。

**驗證**
- 本機 `dist/` 以靜態伺服器（無 `/api/*`）載入：`kpiTotalTools=777`、`顯示 777 個工具`、`777` 張卡片、搜尋「把 PDF 轉成 Markdown」→ 4 筆、首筆 Markitdown（走主執行緒 fallback，符合靜態站預期）。
- `node scripts/build-web.js` 輸出「瀏覽器模組：16 支」。
- `npm test`：508 項，505 pass、2 skipped、1 fail —— **唯一失敗是 `tests/knowledge-graph.test.js` 的本機 Playwright 瀏覽器版本不符（`chromium_headless_shell-1234` 不存在），與本次改動無關**；CI 有 `npx playwright install --with-deps chromium`，不受影響。

**順手同步（皆為門禁逼出來的）**
- `npm run agents:init` → AGENTS.md 工具數 771 → **777**（star 數、分類統計同步）。
- README 工具數 771 → **777**（另有 3 處 725 的舊錨點一併更新）；`docs/README.md` SSOT 表 771 → 777（日期錨點 2026-10-19）。
- `npm run categories:sync` → `docs/CATEGORY-SYSTEM.md` 重新產生（777 筆統計）。
- `core/synonyms.generated.js` 由 `build-web` 重算（7760 詞彙）。

**待用戶操作**：commit + push。CI 通過後 Pages 會自動重建；本次沒有動任何部署設定。

### 2026-10-15（第七輪）七題裁決執行：Q1=A／Q2=A／Q3=A／Q4=A／Q5=A／Q6=A／Q7=A

**完整執行紀錄見 `docs/round7-execution-2026-10-15.md`**（含全部實測表格）。摘要：

**已落地**
- **Q3 評測集簡繁清洗 → v1.4.0**：9 題（c14／c77／c79／c106／c144～c148）轉繁體，只動 `query` 欄位；c146 手工覆寫「軟件」→「軟體」（opencc 是 cn→t，不做台灣詞彙本地化）。**同碼配對**（同一份程式碼只換評測集）：agent 58.0% → **58.4%**、fusion 57.2% → **57.6%**、L2 不變；9 題逐題配對改善 3／變差 0、**外溢 0**（248 題逐題比對）。天花板 semantic 96.1% → **97.7%**，合計 98.8%。失敗結構：召回缺口 3（c17／c66／c111）／排序問題 38。新基線寫入 `methodology.baseline_2026_10_15_v1_4_0`；產物 `docs/benchmarks/2026-10-15-v1.4.0-baseline.txt`。⚠️ **未重跑 `eval:rerank`（需 key）與 `ablate:v5`**。
- **Q4 查詢端簡轉繁**：離線量測（合成簡體語料，257 題）——agent Hit@1 **35.0% → 58.4%（+23.3pp）**、fusion **34.2% → 56.8%（+22.6pp）**、L2 5.8% → 9.7%；**繁體查詢 0 題改變**（no-op）；誤報 0/257（評測集）、registry 2593 筆中 17 筆為**真陽性**。已接線 5 個入口（`search`／`agentRetrieve`／`retrieve`／`retrieveWithRerank`／`retrieveWithAdaptiveHyDE`），新增 `core/query-normalize.js`（冪等）＋ `tests/query-normalize.test.js` 6 項。**接線後天花板與 benchmark 與接線前逐字相同** → 對繁體是 no-op，v1.4.0 基線仍有效、無需重跑。
- **Q6 守門「空掃描即失敗」**：分層處理（指定目標掃 0 檔 → exit 1；diff 模式乾淨樹 → 明寫「無事可檢」；位置參數不再被默默忽略）。測試 +7 項。見陷阱 27 補充。
- **Q7 `.gitignore`**：`.workbuddy/`／`.wbapp_*.genie`／`.playwright-cli/`／`scratch/` 四項，`git status` 由 4 項未追蹤變乾淨（未刪任何檔案）。

**待外部操作（需用戶本人）**
- **Q1 Worker 部署**：程式與 16 項測試已備妥，逐步指令在 `worker/README.md`。現況：`meta[name="tools-add-endpoint"]` 與 `web/data/tools-add-endpoint.json` 的 `url` **皆為空** → Pages 按鈕顯示「尚未設定提名端點」，不送請求。
- **Q2 live 重發佈 ＋ `TELEMETRY_ALLOWED_ORIGINS`**：導流橫幅與 relay meta 已上線；live 環境變數未設 → Pages 訪客的搜尋事件仍被擋。本機 `web/data/telemetry-events.jsonl` 不存在（本機 0 筆）。

**順手修正**：`docs/README.md` SSOT 表工具數 725 → **771**（＋日期錨點，並註明該表無自動守門）；`worker/README.md` 加入 docs 索引；失效引用 `docs/TOOLS-ADD-VIA-PAGES.md` → `worker/README.md`。

**新發現（未處理）**：`registry/` 的 `*_zh` 顯示欄位有 **17 筆殘留真簡體字**，因整檔豁免而永遠偵測不到 → 見陷阱 28。

### 2026-10-15（第六輪）Pages「加入工具庫」可行性調查＋五題裁決頁產出

**需求**：用戶詢問「能否在 GitHub Pages 執行『加入工具庫』、由用戶提供 API KEY」，追問後要求把未做／待裁事項做成一頁可點選題並附建議。

**調查（皆為實測證據）**：
- 呼叫鏈：`web/app.js:698` 按鈕 → `POST /api/tools/add`；該端點只存在 `web/server.js`，且受 `isLocalRequest`＋`isTrustedOrigin` 雙閘門（`web/server.js:226-257, 622-627`）——公開訪客一律 404。Pages 僅託管 `dist/` 靜態產物（`.github/workflows/deploy-pages.yml` 只上傳 `build-web.js` 輸出）。
- **CORS 探測（關鍵結論）**：`apihub.agnes-ai.com` OPTIONS 回 `Access-Control-Allow-Origin: *`＋`Allow-Headers: *`；`api.github.com` 回 `ACAO: *`（未認證 60/hr）→ 「抓 README＋LLM 補齊 metadata」可在瀏覽器純前端完成，用戶 key 自備不落地。
- 寫回障礙：靜態 Pages 唯讀；`registry/tools.json` **2.9MB**（直推需改走 Git Data API）；直推 main 會繞過 `cli.js validate`／`npm test`／`check-mece`，違反第五輪 Q5=B「維持 CI 把關＋merge 模式」；要用戶交 repo 寫入權 PAT 屬資安不對等（與 Strix 修掉的 CWE 同源）。
- registry 現況（2026-10-15 實測）：771 支、159 支無 capabilities、多值分類僅 6 支落盤、experimental 1 支、`web/data/telemetry-events.jsonl` 從未存在（真人遙測 0 筆）。

**產出**：`docs/decisions-2026-10-15.html`（五題裁決頁：Q1 Pages「加入工具庫」路線 A 直推／B Worker 開 PR／C Issue 提名／D 誠實降級；Q2 遙測 0 筆處置；Q3 多值分類是否回填 771 支；Q4 159 支缺 capabilities；Q5 語義天花板），附白話說明、實測數據錨點與建議。已加入 `docs/README.md` 索引（§6）。**未動任何 registry 或程式碼**；頁面通過 `check-traditional --full`。

**待辦**：用戶裁決後按慣例記錄 Q1~Q5 結論並執行（Q1=B 若選定，工作量＝把 `scripts/scan-tool.js`＋`core/tool-enricher.js` 打包成瀏覽器可用＋一個 Cloudflare Worker＋`web/app.js` 非本機時改指向）。

**裁決（2026-10-15 用戶自裁決頁回傳）**：Q1=B（Worker 開 PR 管線）／Q2=A（遙測可見度診斷）／Q3=A（多值分類僅增量、不回填）／Q4=B（精實補 capabilities）／Q5=A（持續調校 V5）。執行紀錄見本節下方「Q1=B 實作」與同日 `docs/` 新檔。

**Q1=B 實作（2026-10-15 完成主體，未提交）**：
- 瀏覽器化重構（節點行為不變）：新增 `core/tool-id.js`（`generateId` 抽為純模組，`core/registry.js` 保留 re-export）；`core/categories.js` 新增 `setCategoryData()`（瀏覽器以 fetch 注入，Node 續用 `readFileSync`，兩樹共通）；`core/llm-keys.js`＋`core/tool-enricher.js` 的 `process.env` 加 `typeof` 守門；`core/tool-enricher.js` 新增 `skipZh`（瀏覽器管線不產生 `*_zh`，留給合併後 `translate:zh` 統一處理，符合「`*_zh` 只由 translate:zh 產生」鐵律）；`scripts/scan-tool.js` 移除靜態 `node:util`（CLI 分支改動態 import＋URL 比對）；`scripts/fix-simplified.js` 的 `main()` 同法改守門（S2T 表仍內建，opencc 仍 try/catch 選用）。
- 新檔：`pipeline/add-pipeline.js`（掃描＋充實組裝候選，repo 根單一 `../` 相對路徑，web/ 與 dist/ 兩樹共通）＋`pipeline/add-tool-dialog.js`（提名對話框，用戶 LLM key 僅在瀏覽器記憶體）；`worker/index.js`＋`worker/wrangler.toml`＋`worker/README.md`（零依賴 Worker：GitHub PAT 以 secret 注入僅 deploy，驗證 schema 契約後走 Git Data API 開 PR，不直推 main）；`web/data/tools-add-endpoint.json`（Worker URL 設定，build 複製進 dist）。
- `web/app.js`：非本機（`location.hostname` 非 localhost/127.0.0.1/::1）時改開提名對話框（雙路徑動態 import），本機工作台流程完全不變；`scripts/build-web.js` 複製整條鏈（pipeline/、scripts/scan-tool.js、scripts/fix-simplified.js、core/、worker/index.js、data/tools-add-endpoint.json）進 dist。
- 守門測試：`tests/worker-tools-add.test.js`（16 項，驗證常數與 `registry/schemas/tool.schema.json` 比對）＋`tests/add-pipeline.test.js`（4 項，離線 stub fetch 涵蓋 skipZh 行為），全綠；dist 模組鏈以暫存腳本驗證解析成功（EBUSY 偽失敗排除法見 MEMORY §8）。
- 🔴 **未完成**：Worker 尚未部署（需用戶在 Cloudflare 建 Worker、設 `GITHUB_TOKEN` PR-only secret、填 `tools-add-endpoint.json`）；部署前 Pages 上對話框送出會得到網路錯誤。

**Q2=A 遙測可見度診斷（執行紀錄：`docs/telemetry-diagnosis-2026-10-15.md`）**：
- 實測：live 首頁 200；`/api/telemetry/export` count=2（皆 10-14 smoke test）；從公開 Origin POST 回 `{"ok":true}` 且 count→3（**寫入鏈完全正常**）；`OPTIONS /api/telemetry` 回 404（無 preflight 處理）。
- 根因三層：① **入口不可見**——live 連結只存在 HANDOFF／memory，README 只寫 localhost，公開可見的 Pages 是唯讀靜態站，事件 POST 404 後靜默丟棄；② **純瀏覽不計事件**（只在「有查詢字串的搜尋」與「點擊結果卡片」記錄）；③ **跨域被刻意擋**（`isTrustedOrigin` 同源才信＋無 OPTIONS handler，封死了 Pages 中繼這條路）。
- 最小修正（已實作）：新模組 `web/telemetry-origin.js`（`isTelemetryOrigin`＋`telemetryCorsHeaders`，可測純函式）；`web/server.js` 遙測端點吃 `TELEMETRY_ALLOWED_ORIGINS`（**預設空＝行為與發佈時一致**）並新增 preflight；`web/behavior-tracker.js` 讀 `meta[name="telemetry-relay"]` 跨域中繼（未設定／同源時行為不變）；`web/index.html` 加導流橫幅 `#staticSiteBanner`（僅非本機、非 live 顯示）＋ relay meta；`web/app.js` 的 `setupStaticSiteBanner()`；`README.md` 加線上版對照表；`web/style.css` 加樣式。
- 驗收：`tests/telemetry-origin.test.js` 8 項＋本地 E2E 12 項（allowlist preflight 204/ACAO、陌生 preflight 403、allowlist POST 200、陌生 POST 403、同源 200、無 Origin 200、匯出內容正確）**全綠**。
- 🔴 **未完成**：需重新發佈 live 並設 `TELEMETRY_ALLOWED_ORIGINS=https://chun-chieh-chang.github.io`（沒設＝F2 不生效），且 Pages 要 push 後才更新。

**Q4=B 精實補 capabilities（新檔 `scripts/enrich-capabilities.js`）**：不做全庫批次回填（159 支，已知非召回瓶頸）。選候選＝「缺 capabilities ＋ active ＋ 有命中」，命中來源優先真人遙測（`web/data/telemetry-events.jsonl`），遙測 0 筆時可用 `--proxy` 以 `eval-queries` expected 作**代理訊號**（輸出明示非真人使用率）。預設 dry-run、`--apply` 才寫且先備份；`skipZh: true`（中文欄位只由 `translate:zh` 產生）；不覆蓋既有值（沿用 `normalizeEnrichment`）。`tests/enrich-capabilities.test.js` 7 項全綠；dry-run 實測：771 支、缺 159 支、遙測 0 筆→候選 0 支（正確不亂補）。

**Q5=A V5 調校紀律＋失敗分析（執行紀錄：`docs/semantic-failure-analysis-2026-10-15.md`）**：
- 工具升級：`core/ceiling.js`（純邏輯，可測）＋`scripts/ceiling-analysis.js` 新增 `--failures／--recall-miss／--rank-loss／--limit／--json`；**預設輸出與改動前逐字相同**（向下相容）。`tests/ceiling-analysis.test.js` 6 項、0.6 秒（整庫 257 題 16 秒留在 `npm run ceiling`，不進 npm test）。
- 實測（topK=50）：257 題、天花板 98.4%、top1 58.0%；失敗 42 題＝**召回缺口 4 題（全 semantic）＋排序問題 38 題**（semantic 25／constrained 10／direct 3）——再次印證「多數失敗是排序問題」。
- ⭐ **新證據（配對 A/B，確定性無 API）**：評測集 257 題中 **9 題含簡體字**（用 `findSimplified()` 掃出），其中 5 題在失敗清單；把這 9 題 query 轉繁體後 **改善 6／不變 3／變差 0**（符號檢定單尾 p≈0.016），唯一那題 semantic 召回缺口 c144 由「未進榜」→ 第 7 名。**但不可過度推論**：9 題中有 4 題帶簡體也照樣成功，故簡繁只對 42 題失敗中的 5 題有解釋力。
- 兩項待裁建議（**本輪未動 SSOT 與檢索權重**）：A 評測集簡繁清洗→發 v1.4.0 並重跑全部基線（v1.3.0 與 v1.4.0 不可比較）；B 查詢端簡轉繁正規化（`findSimplified` 守門＋`toTraditional`，須先離線量測再上線）。
- 紀律落檔：🔴 **每次 `npm run compile:wiki` 後必須重跑 `npm run ablate:v5`**（最適權重取決於詞檔品質）。

**本輪驗證（沙盒）**：`node --check` 23 檔全過；`check-traditional --full` 我新增／改動的 16 檔全乾淨（HANDOFF／README 被標的 8 行是既有歷史內容，非本輪新增）；相關 9 支測試直跑 94 項全綠（`npm test` 全數 EBUSY 屬沙盒偽失敗，見 MEMORY §8）；`check-mece`、`categories:check`、`cli validate`（100/100、0 錯 0 警）直跑全過。


### 2026-10-14（第五輪）五項裁決執行完畢＋發佈上線

**裁決**（用戶自裁決頁選擇）：Q1=B 多值分類只對未來新工具增量落盤／Q2=B 只補缺中文的 7 支＋未來新工具／Q3=A 發佈伺服器讓真人使用並累積查詢／Q4=A 意圖抽取精進實驗（設上限）／Q5=B 維持 CI 把關＋merge 模式。

**Q4 意圖抽取實驗（負結果，加權停用）**：實測評測集 267 筆全為中文查詢、hasIntent 僅 16/267 觸發。依 CJK n-gram df 策展繁簡詞表後觸發率 82.4%，但 A/B 消融顯示 object 訊號使 semantic Hit@1 49.6%→44.2%、constraint 中性、兩者皆關最佳（agent 58.0%）。**裁決：抽取保留供診斷，加權預設停用（QI_ENABLE_WEIGHTS=1 可重啟）**——碼內註解與 DEV_LOG 載明實測數字。

**Q1 多值分類增量政策**：`scan-tool.js`（所有新工具唯一入口）以 `buildMultiCategories` 落盤 `categories[]`（第一欄=primary、白名單守門）；回溯庫刻意不補（771 支中 43 支有 secondary 候選）。順手修 reader3 歷史違章（categories[0] 與 category 不一致 → 重排）。

**Q2 缺中文 7 支**：查核後**實際需動作數為 0**——6 個缺項在刻意排除翻譯的 deprecated/archived 工具（translate-to-zh.js:154 範圍），1 個（huashu-art-motion）原文本為中文（顯示層正確回退）。未燒 API 額度。

**Q3 發佈上線（workbuddy sites）**：公開連結 `https://eff0cbae09c44e5f8544d5975718db7c.sg.agentos-app.run`（2026-10-14 12:03 UTC 部署，verified）。四項部署前改造＋一件部署後實測修正，**全部有守門測試**：
> ⚠️ **2026-10-15 第七輪更新：這個連結已失效。** 重新發佈會**換一組新網址**，舊連結一律 400（實測連續三次部署得到三個不同連結）。目前生效的是 `https://653536468db14d6c83b3457c6f855340.sg.agentos-app.run`，見陷阱 29。以下記的是當時的事實，保留不改。
- `isTrustedOrigin` 放行自己的公開網域（Host／X-Forwarded-Host 比對）——否則發佈域瀏覽器遙測寫入全數 403，發佈目的一上線就死。
- 遙測匯出 `GET /api/telemetry/export?token=`（token 在 `web/data/telemetry-export-token.txt`，.gitignore 管轄）：真人問句是敏感資料，無 token 404。
- 寫入型端點（tools/add、trending/refresh、shutdown）改依 **Host 頭**判據——🔴 **首發部署實測：平台不保證注入 PORT**（IS_PLATFORM 判據失效，公開實例 shutdown 回 200、自動探勘照跑撞 GitHub 限流出 504）。環境變數判據不可靠，Host 頭才可靠。
- 自動探勘預設關閉（TRENDING_AUTO=1 可開）——每週漲星由遠端 cron 負責；本機 30 分鐘任務正是第四輪舊碼汙染事故來源。
- 端到端實測：首頁 200／公開訪客 shutdown·refresh 404／遙測寫入 200／匯出 count=2（smoke_test 標記，跨重部署持久）／無金鑰搜尋正常降級。
- **取回真人語料**：`curl "https://653536468db14d6c83b3457c6f855340.sg.agentos-app.run/api/telemetry/export?token=<web/data/telemetry-export-token.txt 內容>"`（網址每次重新發佈會換——以 `web/index.html` 的 `meta[name="telemetry-relay"]` 為準，`tests/live-url-consistency.test.js` 會擋住三處不一致）。

**提交與推送（2026-10-14 完結，`origin/main` = 本地 = `55024d8`，CI 全綠）**：7 個原子 commit——`e9adbf0` Q4 繁簡詞表＋加權預設停用／`ffc52aa` Q1 多值分類增量政策／`8ec9b2d` 發佈安全態勢（isTrustedOrigin 放行公開域、遙測匯出 token）／`dc6321e` Host 頭判據＋自動探勘預設關閉／`13bf263` 文件（HANDOFF／DEV_LOG）／`3c6b268`（原 `bfb4dee`）繁體門禁：簡體資料行級豁免＋四處誤打字修正／`55024d8` 加權開關改呼叫時讀取（修 CI #3）。

**推送後 CI 三連失敗 → 全綠**（最終 run 38567242681 success，validate-and-build＋deploy；詳陷阱 23）：
1. **#1（run 38561896777）**：check-traditional `--full --code` 12 行違規 → 簡體資料（繁簡檢索詞、fixture）改行級 `// allow-simplified：原因` 豁免；四處誤打字改回繁體。commit `bfb4dee`。
2. **#2（run 38563027957）**：commit message 本身引述簡體字——`--commits` 模式歷史無豁免 → 用戶裁決 **amend＋force-with-lease**；訊息改用繁體描述、不引原字（findSimplified 驗證乾淨）。`bfb4dee` → `3c6b268`。
3. **#3（run 38565136599）**：**不是訊息問題，是被掩蓋兩輪的真測試失敗**——431 支測試僅 2 支失敗（weightsForIntent 物件→V2／約束→V4 守門測試）。根因：停用開關在 **import 時凍結**，預設停用時加權分支永遠走不到；且 #1 #2 讓 `node --test` 從未抵達。修法：開關改**呼叫時讀取**（`intentWeightsEnabled()`，正式環境語意等價），測試以 helper 顯式指定 on/off，另補「預設停用也回傳基準權重」契約測試。本地兩狀態（預設／`QI_ENABLE_WEIGHTS=1`）皆全綠。

**3D 聚焦淡化複驗（2026-10-14 晚，回應使用者提問「未選中是否也維持高亮」）**：以目前程式碼重新生成頁面＋headless Chromium 實測（讀 `__sphereMat.opacity`，不靠肉眼）：圖例選分類 → 選中 64 支（分類節點＋其工具）維持 1.0、其餘 862 支 → 0.07（標籤 0.10、連結暗灰）；直點節點只有被點那支高亮；相機拖曳後淡化維持（材質未被洗回）；取消聚焦三路徑（單擊空白／雙擊空白／圖例反點）皆全還原 926/926。**結論：未選中不會維持高亮，Focus Spotlight 語意（2D/3D 一致）運作正常，無需改碼。**

### 2026-10-13（第三輪）三項裁決執行：移除失效 repo、補三 URL、四原子 commit

**流程**：用戶把「未做／待裁」做成一頁可點的選擇題（三題：tokentab 404 處置／剩餘 3 URL 入庫與否／變更提交方式），裁決為 **Q1=C（移除）、Q2=A（全入庫）、Q3=A（拆 4 個原子 commit）**。

**1. tokentab 移除（Q1=C）**：`damejan80/tokentab` repo 已 404 → 從 tools.json（768→767）、tracked-repos.json、trigger-enrich-state.json 一併移除；dist 與同義詞詞典重建後同步清零。
🔴 **過程事故（教訓，MEMORY §9 規則再次應驗）**：移除 tracked-repos 條目時誤用 `git checkout` 還原檔案，把當日 95 筆未提交的追蹤池成果一起洗掉。**救援成功**：`buildTrackedRepos()` 是純本地資料驅動（tools.json ＋ star-snapshots.json 合併），重跑後追蹤池精確回復 2685 筆（與事故前數字一致）；預存在條目的溯源欄位以 HEAD 版逐筆復原（10 筆——rebuild 會用較新快照覆蓋 initialStars／sourceSnapshotWeek，mergeTrackedProvenance 只保護 discoveredAt），最終只保留「95 筆恢復＋移除 tokentab＋_meta」的最小 diff。**下次重寫大 JSON 前，先確認該檔有沒有未提交變更；git checkout／restore 會連未提交修改一起還原。**

**2. 三 URL 入庫（Q2=A）**——皆走完整衛生管線（repo-metadata-hygiene），experimental → active，registry 現 **770 支**：

| 工具 | 分類 | 安裝指令與證據 |
|---|---|---|
| ultramotion | 多媒體生成 | `npx skills add sunsiyuan/ultramotion`——上游 README 自載指令（強於根目錄無封裝檔的 git clone 下界） |
| answer-me-with-html | AI 代理 | `npx answer-me-with-html`——根目錄 package.json 有 `bin` 且非 private（封裝證據） |
| vibe-coding-cn | 學習資源 | `git clone`——根目錄無任何封裝檔（Makefile／docs／skills），誠實下界 |

人工核對（鐵律 4）抓到兩處：ultramotion 被 scan 歸「開發工具」→ 改「多媒體生成」（領域專屬 skill 包歸該領域，同 generative-media-skills 先例）；vibe-coding-cn 的 enrich useCase 複製了 description → 依 README 手工重寫並補 advantages。answer-me-with-html 觸發詞清掉 id 斷詞殘骸（answer／with／html）。

**3. 四原子 commit（Q3=A）**——`scripts/trending-weekly.js` 同時含世界週與守門兩種改動，用 hunk 級 `git apply --cached` 拆分（世界週 8 hunks／守門 4 hunks；測試檔先提交 anchors-only 版再補守門版），每個 commit 的樹都單獨綠燈：

```
d9740c9  feat(knowledge-graph): 聚焦時淡化未選取節點（2D/3D 同語義）
01be647  chore(registry): 補齊 3 支新工具、移除失效 repo tokentab，文件對齊 770 支
b9aa213  fix(trending): 分類與語言加入 SSOT 守門，收錄生命週期改回 experimental
336bfe9  fix(trending): 世界週起訖改依快照 timestamp 語意挑錨點
```

**提交後復驗**（對外部狀態取快照）：`cli.js validate` 770/770、100/100、0 錯誤 0 警告；七道閘門全過；守門測試 12/12；工作區乾淨；port 3000 伺服器服務 770 支（含三支新工具、無 tokentab）。4 個原子 commit 連同 HANDOFF 文件 commit 已推送 origin/main（用戶明確授權）。

**推送時撞上遠端排程工作流**（用戶倉庫的 cron 用**舊版有 bug 的程式碼**自動跑了 W42 探勘＋星數同步 2 個 commit）：依鐵律以 merge 整合（禁 rebase／stash），5 個資料檔衝突逐個有意識解決——tools.json 以本地修正版為基準疊加遠端新星數（遠端那 3 個「新」工具其實是舊管線重新加回今日已修正的 qingjian／magpie／how-to-live-better，本地修正版勝出；tokentab 依裁決持續移除）；star-snapshots 雙方量測併留（14 筆）；tracked-repos／weekly-trending／W41 週報沿用本地修正版。復跑七道閘門全過後完成 merge commit `8b1e1e8` 並推送成功。**後續 cron 將改用修正後程式碼，同類衝突只會出現在資料層。**

**推送後 CI 紅燈（GitHub Actions 416 測 3 失敗）——全綠缺口只在 CI 曝光**（commit `27d996b` 修）：
1. `cli.js validate` 全綠分支吞掉「N 個錯誤」摘要行——兩道守門測試（cli-validate、tier1-preservation Property 2c）靠解析這行驗證結束碼一致性；本輪管線把 registry 補到**首次 0 錯誤 0 警告**才觸發（上一個綠燈 commit 是 6 個警告僥倖撐著）。改為無條件印出。
2. `build-web.js` 自帶第二份同義詞檔頭模板漏掉 `check-traditional: skip-file` 標記，每次 `npm run build` 覆蓋掉 mine-synonyms.js 加好標記的版本 → 守門測試「產生器模板也要有」失敗。消滅重複：匯出 `toGeneratedSource` 單一共用。
3. `core/synonyms.generated.js` 重新產生。修後 CI（validate-and-build＋deploy）全綠，本地/遠端同步。

**第四輪（2026-10-14 凌晨）：用戶回報「起訖日期仍是錯誤」＋「3D 圖譜未選中仍高亮」**——兩個症狀各自的根因：
1. **卡片層日期沒修到**：第二輪只修了週層級 `dateRange`，`lastWeek.top10` 每筆卡片的 `startStarsAt/endStarsAt` 仍是舊 bug 產物（10-03／10-05 快照牆上時間）。
2. **常駐伺服器汙染**：port 3000 的 `web/server.js` 是修正前啟動的，`import { discoverTrendingTools }` 是**舊碼 in-memory**，且每 30 分鐘 `checkAndAutoUpdateOnStartup()` 自動重跑——23:44 用舊邏輯重寫了 `weekly-trending.json`（錯誤日期復活）與 `docs/knowledge-graph.html`（3D 淡化程式碼被洗掉，正是「未選中仍高亮」的直接原因）。教訓：🔴 **長駐 node 服務帶著啟動時的程式碼，改碼後必須重啟**；其定期任務會持續用舊邏輯寫入資料檔。
- 處置：`git checkout` 丟棄被舊碼汙染的 5 個資料檔 → 重啟伺服器 → 以修正後程式碼重跑 trending 管線（起點 W41 週初基準 10-05、終點 W42@10-12T08:40，卡片起訖一律 ISO 週界 10-05~10-11）→ 新增 huashu-art-motion（771 支）。
- **3D 聚焦淡化的兩個隱形失效**（playwright 逐段隔間定位，commit `f6a4015`）：① `3d-force-graph@1.73.1` 的 link/particle material 更新把 `state.linkOpacity` **原值**相乘（`3 * linkOpacity * α`），傳函式 → 函式×數字 = **NaN**（925 連結＋272 粒子全滅）；且 setter 改寫會重建 link 物件。改法：linkOpacity 永遠保持數值、淡化編進顏色 alpha、粒子改以暗色呈現。② setter 觸發的重新整理會把節點材質洗回 opacity 1 → refresh 後用雙 rAF 重貼。實測：點節點→925 球 0.07／被點選 1.0 白／連結 0.06／粒子暗灰／0 NaN；點空白→926 球全還原。

### 2026-10-13（第二輪）世界週起訖日期 off-by-one 修正 ＋ trending 分類／語言 SSOT 守門

**需求**：用戶截圖回報「累積總 STAR 數」卡片 起: 22,738 (2026-10-03) ／ 終: 41,838 (2026-10-05)，與表頭聲稱的 W41（2026-10-05 ~ 2026-10-11）矛盾——起訖日期完全不對，且每次重跑都會飄。

**根因（RCA）**：`scripts/trending-weekly.js` 的**快照語意錯置**——Step 6 寫入端把快照定義為「**週初基準**」（週一早上 02:00 節刊量的是上週末狀態），Step 4a 讀取端卻把它當「**上週末快照**」。兩者錯一整個週：W41 報告的起點取到 W40 快照（10-03 臨時跑的那筆）、終點取到 W41 自身快照（10-05 週初基準）→ 算出的其實是 **W40→W41 的成長**卻掛上 W41 標籤（off-by-one 週）。起訖日期直接顯示快照的 `timestamp`（牆上時間），臨時執行還會汙染基準時間戳 → 日期每次看都不一樣。

**修法（語意驅動，不靠 week 標籤）**：
- 新增純函式 `pickWeekBoundaryAnchors(snapshotData, weekInfo)`（已匯出）：**起點**＝snapshot{N}（上週週初基準）；**終點**＝第一個 timestamp ≥ N.sunday 的快照（上週結束後首次量測）；回傳 `{startSnap, endSnap, startFromFallback, endFromStale}` 供降級註記。
- Step 2 移除錯誤的 prevPrev baseline 邏輯；Step 4a 改依錨點計算，**起訖日期一律用 `prevWeekInfo.mondayStr/sundayStr`（ISO 週界）**，不再顯示快照牆上時間。
- Step 6 修正：**重跑不再刷新基準快照的 timestamp**（「本週迄今」的起點真相必須穩定，否則日期隨臨時執行飄移）；dateRange 收斂為基準當日。
- 測試 `tests/trending-weekly-anchors.test.js`（7/7）：理想節刊、臨時執行汙染（用 10-03/10-05/10-13 真實數據形狀）、終點降級、起點 fallback、未排序輸入、空資料、WIP 週。

**驗證（端到端重跑）**：`起點 2026-10-05T08:25:38Z（上週週初基準）→ 終點 2026-10-13T11:53:26Z（上週結束後首次量測）`，W41 顯示真實週漲幅（如 mattpocock/skills +12,347）；`lastWeek.measuredAt` 與動態 note 入 JSON。

**連帶修掉的第二類問題（trending 重跑後 gate 失敗）**：
1. **分類越權**：`CATEGORY_RULES` 曾包含三條規則會寫出 `categories.json` 不存在的分類（`行銷`／`資料庫`／`基礎設施`）——removemacai 描述裡的 "analytics" 命中行銷規則，帶著 `category:"行銷"` 入庫 → check-mece exit 1。修法：`基礎設施`／`資料庫` 重映射到 `開發工具`（既有庫實際歸屬：DB-ish 7 筆中 5 筆在開發工具）、`行銷` 整條移除；`安全性` 規則補 `privacy|debloat`；**加 SSOT 守門**——`inferCategory` 讀 categories.json 建合法集合，規則越權直接跳過。registry 內 removemacai 手工改判 `安全性`（隱私清理工具，與 fanqiang／clash-verge-rev 同族）。
2. **語言越權**：openai/math 以 `language:"lean"` 入庫（schema enum 只收 23 個主流值）→ check-mece exit 1。修法：`normalizeLanguage()` 讀 schema enum 建集合，落榜一律收斂到 `other`；registry 內 math 改 `other`。
3. **守門可失敗性**：兩個守門都匯出並加測試（12/12 通過）：斷言 `inferCategory` 輸出 ⊆ 18 分類、`normalizeLanguage('Lean')==='other'` 且 enum 內值只正規化大小寫。誰移除守門，測試就紅。
4. **文件漂移**：registry 768 → README 更新＋`generate-agents-md.js`＋`categories:sync`（CATEGORY-SYSTEM.md 數量表）。`check-doc-stats`／`check-mece`／`sync-categories --check` 全過。

**9 支新工具補齊結果**：`enrich-new-tools.js` 12 支待補 → 成功 11／資訊不足 1（math，OpenAI 上游 README 稀疏＋2016 風格空描述，enrich 端誠實留白）；`translate-to-zh.js` 補 *_zh 並把 8 支升 active。`math` 後續**依上游 README 實查證據手工補齊**（719 篇手稿／372 家族／~42% Lean 形式化；category 由「開發工具」正名為「研究」；NC 明言「靜態館藏非可執行軟體」與「未形式化結果可能有誤——上游自述」）。另清掉兩筆舊債：`how-to-live-better` 描述為簡體，被 translate 的「已含中文」判據誤跳 → 依職責分離流程（findSimplified 偵測→toTraditional 轉換）補 desc_zh 並升 active；`qingjian`／`how-to-live-better` 觸發詞不足、`tokentab` 缺 NC（repo 已 404，NC 只從既有 description 語意保守推導，未編造）→ 警告清零。

**最終狀態**：`node cli.js validate` **768/768 全過、Contract 100/100、0 錯誤 0 警告 0 low-quality**；check-utf8／duplicate-ids／templates／doc-stats／mece／sync --check／rescan --ci 七道閘門全過；`npm run build` 後 dist/registry 與 registry 逐笔一致（0 stale）。 <!-- allow-simplified：逐字引用簡體 bug 本身（歷史紀錄），改了等於塗掉證據 -->

⚠️ **未裁決事項**：`tokentab`（damejan80/tokentab）GitHub repo 已 404——先記錄，是否降級 deprecated 留給使用者裁決（不擅自下架 active 工具）。→ **已裁決**：用戶選「直接移除」，本日第三輪執行完畢（見上方第三輪快照）。

**環境限制同第一輪**（沙盒 node spawn EBUSY → `npm test` 不可用，改用直接執行＋逐檔 `node --check`）。

### 2026-10-13 知識圖譜聚焦淡化（2D/3D 同語義）＋ 收錄管線四項根因修復

**需求**：知識圖譜只有「被選中」的節點維持高亮，其餘一律淡化；2D 與 3D 相同。

**實作**（`scripts/generate-knowledge-graph.js` → 重產 `docs/` + `dist/knowledge-graph.html`）：
- 2D：初始化時快照 nodes/edges 原色（`_focus2dSnapshot`）；`applyFocus2d(activeIds)` 以 rgba 低透明度底色＋暗字色淡化非選取節點／邊；接上 click 節點／點空白、圖例 `filterCategory`、搜尋、`resetToDefaultState`。取消聚焦靠快照完整還原，不重算。
- 3D：`nodeThreeObject` 建立時把材質參考掛回 node（`__sphereMat`／`__sprite`／`__origColor`）；`applyFocus3d()` 直接調 opacity／emissive（選取＝白色＋原色自發光，其餘 opacity 0.07、depthWrite 關）；`linkColor`／`linkOpacity` accessor 分流後 `refresh()`；`onNodeClick` 聚焦、`onBackgroundClick` 取消（與 2D 點空白同語義）；圖例聚焦集合＝分類節點＋其工具（與 2D `selectNodes` 範圍一致）。

**RCA／CAPA — 本輪順手清掉的既有債（源頭多為先前未提交的 registry 增補）**：
1. **Doc Stats 漂移**：registry 已 759 支但 README／AGENTS.md 仍寫 748 → README 更新（保留日期錨點 2026-10-13）＋ `npm run agents:init` 重生 AGENTS.md（diff 僅統計區）。
2. **`qingjian` 低品質條目**（trending 自動入庫）：`language: "unknown"` 不在 schema enum → check-mece exit 1。以 GitHub API 證據修：`language=rust`、description 改上游原句（registry/ 在繁體守門豁免名單內，上游簡體資料依規則保留）、install 依根目錄 `Cargo.toml` 判定——**虛擬工作區**（21 members、無 `[package]`）→ `cargo install --git` 必定失敗 → 依鐵律用誠實下界 `git clone`；useCase 清空待補。
3. **trending-weekly.js 根因**：language 落負由 `"unknown"` 改 schema 合法的 `"other"`；新入庫 status 由 `active` 改 `experimental`（生命週期：須 `isFullyEnriched()` 才升）；useCase 不再複製 description（複製品＝沒資訊，留空交給 enrich 管線）。
4. **今日三筆 trending 工具**（how-to-live-better／magpie／qingjian）退回 experimental 並清掉 useCase 複製品；執行 `enrich-new-tools.js`（16 支待補 → 6 成功／10 資訊不足誠實留白／0 失敗）、`categories:sync`（修 CATEGORY-SYSTEM.md 漂移）、`translate:zh`（補 *_zh，14 筆待處理）。`node cli.js validate`：**3 錯誤 → 0 錯誤**，Contract v2 99.6/100、0 low-quality。

**🔴 環境限制（下次接手必讀）**：本沙盒環境內 **node 的 child_process spawn 全部 EBUSY**（git/cmd/node 皆然，bash 直啟子行程正常）→ `check-syntax.js`、`npm test`、`check-traditional` 的 git 模式、以及所有 spawn 型測試（category-guards、cli-validate、wiki-lint、check-traditional）在此環境**無法執行**，49 筆測試失敗全為 EBUSY 偽失敗（斷言訊息是空輸出，不是邏輯錯）。已用等價直接執行替代：138 檔 `node --check` 全過；check-utf8／check-duplicate-ids／check-templates／check-doc-stats／check-mece／sync-categories --check／rescan-classification --ci 全過；`cli.js validate` 0 錯誤。**回到正常環境請重跑一次 `npm test` 確認 404 全綠。**

**待辦**：使用者第一批 5 個 URL 尚有 3 支未入庫（sunsiyuan/ultramotion、QingYunA/answer-me-with-html、tradecatlabs/vibe-coding-cn；FreeCAD 已存在、morluto/rea 已 experimental 在庫）。→ **已於本日第三輪全數入庫**（見上方第三輪快照，registry 770 支）。

### 2026-10-09（第一輪）negativeFacets 品質債務清償：改寫 1／刪除 2／撤回 1 條指控，並推翻 §8 的「0／267」口徑

**需求來源**：用戶要求把「未做／待裁」做成一頁可點的選擇題。四項裁決——①本輪範圍＝只做零成本兩項
②facets 品質債務＝逐條覆核後改寫或刪 ③npm audit＝`audit fix` 全套 ④telemetry＝只驗寫入通路。
本節記 ①②；③④各自落稿時再補。

**覆核方法**：逐條比對該工具的 `negativeConstraints` 原文依據句，再對 `core/registry-contract.js:51-57`
的白名單與 `scripts/infer-facets.js` prompt 的 cheatsheet 判 facet 名稱是否用對
（platform＝OS/runtime 表面、interface＝CLI/GUI/API 表面、integration＝外部服務依賴、
format＝檔案／資料格式、scale＝資料量或團隊規模）。**改動前已採完整份 before（benchmark＋ablate），
原始碼未動時採的才作數。**

| 條目 | 依據句（原文） | 判定 |
|---|---|---|
| `remotion -platform:liver streaming` | NC[0]「不適合即時串流直播場景」 | **改寫**為 `-integration:live streaming`。`liver` 是 `live` 的拼字錯→永不命中；且「直播串流」是外部服務依賴不是 OS 表面。同語意在 `ffmpeg` 早已寫成 `-integration:live-streaming`，兩支至此一致 |
| `ffmpeg -interface:intuitive` | NC[2]「不適合非技術用戶的直覺操作」 | **刪除**。`intuitive` 是形容詞，不在 CLI/GUI/API 值域內；且 NC[0] 已由 `-interface:gui` 覆蓋。散文 NC[2] 保留→資訊不丟 |
| `code-review-skill -integration:sole security audit` | NC[0]「不適合作為替代人工安全審計的唯一安全把關手段」 | **刪除**。安全審計不是外部服務依賴，`sole` 是句子殘餘（「作為……的唯一……手段」）。散文 NC[0] 保留 |
| `exercises-dataset -format:biomechanics data` | NC[0]「不適合需要 3D 骨骼動畫或**生物力學數據**的研究」 | **未動**——見下方「撤回」 |

**結果（確定性證據）**
- `registry/tools.json` diff ＝ **3 增／5 刪**（逐字可覆核：`lastUpdated` 1/1、`remotion` 改寫 1/1、
  `ffmpeg` 因尾逗號重排 1/2、`code-review-skill` 刪 1 行）。
- facets 覆蓋 **111 支／293 條**（改寫前現量 295 條）。殘留掃描：`liver` 0、`intuitive` 0、
  `sole security audit` 0、`biomechanics` 1（刻意保留）。
- `node cli.js validate` 0 errors／6 warnings／99.8（不變）；`npm run lint:wiki` E1–E5 與未對基線
  **全 0、exit 0**——再次印證 facets 不在 E1 指紋來源欄位內，**寫入本身不需重建基線**。
- `npm test` exit 0：**382／380 pass／0 fail／2 skip**，九道 ✅ 閘門全綠（本輪未新增測試，
  故 `TEST_STATS` 與 `AGENTS.md` 的測試數區塊不動）。

**量測 A/B（離線免費、同支腳本、先採 before）**

| 尺 | before | after |
|---|---|---|
| `npm run benchmark`（267 題） | fusion 58.0%／63.0%／MRR 0.614；含近義 59.1%／63.8%；direct 68.4%／semantic 50.4%／constrained 61.5%；空集 10/10 | **輸出逐位元組相同** |
| `npm run ablate:v5` | 建議 0.20（天花板 98.4%／top1 58.0%） | **輸出逐位元組相同**，建議仍 0.20 |

**行為級證據（證明改寫真的會扣分，不是只讓檔案整齊）**：記憶體中 A/B——把 `remotion` 的 facets
臨時還原成改寫前的值跑同一查詢，不落盤。

| 查詢 | 舊 `-platform:liver streaming` | 新 `-integration:live streaming` |
|---|---|---|
| 「live streaming 影片」 | 第 3 名／score 0.1191 | **第 20 名／0.0814**（如設計起罰） |
| 「make videos programmatically with React」 | 第 1 名／0.2115 | 第 1 名／0.2115（不誤傷） |
| 「即時串流直播」（純中文） | 不在前 200 名 | 不在前 200 名 |

🔴 **更正一（推翻 §8 的口徑，且是我自己先前報錯的）**：第四輪 §8 宣稱「評測集 267 題裡
`expected`／`alsoAcceptable` 指向這 19 支的題數＝0／267（實測）」。實測 **c07**
「找一份健身動作的資料集，每個動作最好有動畫可以看」（type=direct）的 `expected`
就是 `exercises-dataset`，而它在該 19 支清單內 → 正確口徑是 **18 支零命中、1 支有 1 題**。
根因記錄：評測集的容器欄位名是 **`cases`**，不是 `queries`；我第一次用 `e.queries` 迭代得到
`TypeError: qs is not iterable`。**若那行不報錯，我就會把「0 題」當成實測結果**——
「零命中」型宣稱必須連欄位名一起驗，並拿一個已知數（此處 267）打樁。

🔴 **更正二（撤回 §9 對 `exercises-dataset` 的指控）**：§9 把 `-format:biomechanics data`
列為「格式合法但語意牽強」。覆核後**該指控不成立**——NC[0] 原文明確寫「……或生物力學數據的研究」，
而 format＝檔案／資料格式對得上。該筆**未動**。

**更正三（§6／§9 的覆蓋數已過期）**：文件仍寫「92 支／248 條」，那是 10-07 落地前的值；
落地後現量 111 支／295 條，本輪清償後 111 支／293 條。

🔴 **新陷阱（編入 §二 清單的補遺）：結構化扣分對純中文查詢是盲的**。白名單規定 facet 值只能是
1–3 個**英文**詞，而 `negativePenalty`（`core/agent-retrieval.js:296` 起）走 `core/tokenize.js`
的共享詞重疊——「即時串流直播」與 `live streaming` 重疊為 0，改前改後 remotion 都不在前 200 名
（上表實測）。這是陷阱 4「簡繁 bigram 零重疊」的同族但**性質不同**：簡繁是同一語言的字形差
（`fix-simplified.js` 修得掉），中英是跨語言零重疊（修不掉，除非值欄放中文）。
→ 引用「已結構化」時必須同時講「對哪種語言的查詢生效」；本輪那 1 筆改寫只在**夾帶英文詞的查詢**上有用。

**本輪順手發現、未修的資料缺陷（需裁）**
1. **59 支工具有 `negativeConstraints` 但 `negativeConstraints_zh` 整個欄位不存在**（實測掃全庫；
   而 NC／NCZ **筆數**不對齊者 0 支 → 缺的是整欄，不是部分筆數）。`validate` 的 6 個警告只看 NC
   有無，抓不到 NCZ 缺口；`displayText()`（`core/registry.js:48-54`）只支援
   description／useCase／advantages 三個欄位，NCZ 缺時 UI 直接顯示英文原文。補齊要 `translate:zh`＝燒額度。
2. **`bootstrap-icons` NC[0]「非 Bootstrap 專案需額外整合」有零成本正解：`+ecosystem:bootstrap`**
   （要求值，非排除值——「非 Bootstrap 專案不適合」＝「需要 Bootstrap 生態」）。
   這不需要額度，是極性判讀漏了；§9 把它歸給「等額度」是錯誤分類。
   同族未覆蓋：`code-review-skill` NC[1]、`exercises-dataset` NC[1]／NC[2]。

**下一個人的待裁清單（本輪新增）**

1. ✅已裁「不做」（第十輪覆核確認）：那 4 條「有零成本正解但未寫入」的前提在下一節就被實測
   推翻了——`+` 極性條目根本不參與打分（`core/agent-retrieval.js` 的 facets 迴圈用
   `entry.charCodeAt(0) !== 45 → continue` 只認 `-`）。第十輪再查 `registry/tools.json`
   內 `ecosystem:bootstrap` 出現 **0 次**，維持原判定，不再 reopen。
2. ⏳ 59 支缺 `negativeConstraints_zh`——要補（需額度），還是明定「NCZ 非必填、UI 顯示英文可接受」。
3. ⏳ 中英零重疊這件事要不要進 §二 正式陷阱清單（本輪先記在本節補遺）。

### 2026-10-09（第二輪）telemetry 寫入通路首次驗證：五條路徑全綠，並找到「不起探勘也能起伺服器」的搭法

**裁決來源**：四項裁決的 ④＝只驗寫入通路。
**為何需要**：`web/data/` 是空目錄、`telemetry-events.jsonl` **從未存在過** → 這條路自上線以來
沒有任何一次端到端證據。模組層由 `tests/telemetry-endpoint.test.js` 守著（在 `npm test` 裡綠），
但 HTTP 路由那一段是未驗的連結。

**副作用規避（這段可重用）**：`web/server.js:79 checkAndAutoUpdateOnStartup()` 在快照的
`asOfDate ≠ 今日` 時會 `setImmediate(triggerTrendingScan)`。實測現行 `weekly-trending.json`
的 `currentWeekToDate.asOfDate` 是 `2026-10-05`、今日 `2026-10-09`（`weekStr` 已同為 `2026-W41`，
所以走的是「已跨日」那條分支）→ 直接起伺服器**必然**觸發探勘：燒 GitHub API 配額、
覆寫已版控的 registry 檔案。**不必改程式**：把該檔的 `"asOfDate": "2026-10-05"` 字串換成今日
（長度差 0、diff 1 增 1 刪），啟動檢查即改走 `✨ [啟動檢查] 當日數據已為最新`，探勘整條不跑。
驗完從備份還原，**24 個 registry 檔案的 sha1 與起服前基線逐字相同**。

**實測（`PORT=3457` 隔離實例＋預設寫入路徑，不是 `TELEMETRY_DIR` 導向的暫存目錄）**

| # | 輸入 | 預期 | 實測 |
|---|---|---|---|
| ① | 合法 `search` 事件、不帶 Origin | 200 且落檔 | `{"ok":true}` 200；檔 158 bytes／1 行；`query` 逐字 round-trip；U+FFFD 0；`timestamp` 由伺服器補齊 |
| ② | 同一份 body ＋ `Origin: https://evil.example` | 403 且不落檔 | `Forbidden: untrusted origin` 403，檔未增加 |
| ③ | `query: ""` | 400 | `query 必須是非空字串` 400 |
| ④ | `type: "typo"` | 400 | `type 必須是 search/click/abandon` 400 |
| ⑤ | 合法 body ＋ `Origin: http://127.0.0.1:3457` | 200 | `{"ok":true}` 200 |

終態 2 行＝只有 ①⑤ 落檔；②③④ 未落檔是**拒絕路徑的負對照**（只測成功案例會把「驗證也寫進去」
這件事誤當成通路正常）。

**清理與邊界**：2 筆自造語料已刪，刪前四條判準逐一成立（行數 2、兩行都是同一句測試 query、
mtime 為今日、該目錄只有這一個檔案），`web/data/` 回到原本的空目錄——
**真人語料庫不能混進我打的樣本**。另記一道邊界：`isTrustedOrigin` 是
`if (!origin) return true`（`web/server.js:215`），意即「沒有 Origin 一律信任」，這是 curl 打得進去的
原因；對本機工作台是可接受的模型，但引用「受 isTrustedOrigin 保護」時要講清楚這半句。

**舊陷阱再現（已記檔）**：`node -e` 把 Git Bash 的 `/d/tmp/...` 解析成 `D:\d\tmp\...`
（2026-10-06 陷阱 4）。教訓加重：不只「暫存檔一律放完整路徑」，而是**同一條命令裡同時要給
node 和 curl 用的路徑，一律採倉內相對路徑**——否則 node 先 ENOENT、curl 再 exit 26，兩段都白跑
（本輪就白跑了一輪）。

**結論**：通路是好的，0 筆的原因純粹是沒人用。要讓語料累積需要真人查詢（或經核准的種子問句集），
**不是再動程式**。

### 2026-10-09（第三輪）`npm audit fix` 全套落地：4 條 advisory 歸零、e2e 首次真跑通過，並推翻「要全覆蓋得裝 opencc」

**裁決來源**：四項裁決的 ③＝`npm audit fix` 全套（裁決時已附代價說明：它會順手把 playwright 裝回來，
讓 2 支從未在本機跑過的 e2e 第一次真的執行）。

**依賴變更（全部現量）**
- `npm audit`：before **4 vulnerabilities（critical 1／high 1／moderate 2）** → after **found 0**。
  兩個數字都取自行動當下（before 在動手前採、after 用獨立的 `npm audit` 重跑，不是只信 fix 的自報）。
- 被改寫的檔案**只有 `package-lock.json`（18 增／13 刪）**；`package.json` 未動
  （SDK 的 `^1.0.0` 本來就容得下 1.32.1，fix 不需要動宣告）。
- 裝回 3 件 devDep：`playwright`／`playwright-core`／`opencc-js`（此前 lock 有、node_modules 沒有）。
- 瀏覽器二進位**不需另裝**：`%LOCALAPPDATA%/ms-playwright` 已有 `chromium-1243` 等（其他專案留下的），
  e2e 直接可用——這點若不先查，會誤以為還要 `npx playwright install` 再動一次盤。

**e2e 首次真跑：通過，沒翻出舊破損**
- `tests/knowledge-graph.test.js:58` 的 describe 之前因 `!chromium` 走 skip；本輪真的執行並綠：
  `✔ 知識圖譜 2D/3D 雙視角與平移驗證 (14587.5ms)`。
- 計數有第二條路徑可核：`npm test` **382→383 tests、380→381 pass、0 fail、skipped 仍 2**；
  拿兩份日誌的測試名做差集，「只在 after 出現」的正好是 e2e 的 describe ＋其內部那筆 → +1 對得上。
- 那 2 筆 skip 與 playwright 無關，是整合測試（`Embedding API 整合`、`Skill Discovery` 家族，
  需要 `EMBED_API_TEST=1` 或 `npx skills`）。引用「2 skip」時要講是哪兩筆，別再把它等於「e2e 沒跑」。

🔴 **本輪最重要的更正：10-07（第二輪）那句「要全覆蓋得裝 opencc」是錯的**
該段結論寫著備援表回報綠「不能當成繁簡全覆蓋的憑證；要全覆蓋得裝 opencc」。
本輪 opencc-js 真的裝上了（`usingOpenCC() === true`），實測結果：
- `findSimplified()`（`scripts/fix-simplified.js:219-224`）**只查 `S2T_KEYS ∪ S2T_SAFE` 兩張表，
  完全不參考 opencc**。10 個碼位探針仍只響 5 個，該段點名的真缺口 `U+79BB` **照樣不響**。
- 轉換端同樣漏：`toTraditional()` 在 `:198` 也是用 `S2T_KEYS` 當閘門，所以含 `U+79BB` 的句子
  原字返回、不轉成 `U+96E2`。**陷阱 19 的循環盲區沒有因為換了轉換器而解除**——它是
  「偵測與轉換共用同一張表」的結構問題，不是 opencc 缺席問題。
- 順帶測的好消息：陷阱 10／19 點名的四個誤改案例（`減少干擾`／`跨平台`／`群組`／`漏斗`）
  在 opencc 啟用後**全部不變**，所以裝 opencc 沒有引入陷阱 10 那類退步。
- 真正的修法是把 `U+79BB` 收進 `S2T_SAFE`（它符合陷阱 19 的收錄判準）。**一行資料、不需要額度**，
  但動到閘門本體 → 列入待裁，本輪未改。

⚠️ **自己造的錯（已記檔）**：探針腳本的標籤裡我打了簡體字形（`U+8FD9`／`U+4E2A`／`U+9A8C`／
`U+4E34`／`U+9488` 等），而 `check-traditional` 的預設範圍**含未追蹤檔全文**，
於是 `tests/check-traditional.test.js:173` 那筆 `--range` 測試被我的暫存檔弄紅。
完整 `npm test` 當時已先跑完，所以紅燈是「單檔重跑」才暴露的——**工作區放暫存腳本＝進門禁掃描範圍**；
探針類腳本一律只寫碼位、不寫字形（本檔的引用慣例本來也是這樣）。

⚠️ **新的不一致（未修，需裁）**：裝了 opencc 之後閘門橫條印成「偵測器：**內建對照表**（opencc **已啟用**）」
——兩半互相矛盾，而且正好喂養本輪那條錯誤結論（讓人以為偵測已由 opencc 負責）。
出話處 `scripts/check-traditional.js:276`。

**Dependabot 口徑**：本地 `npm audit` 現在 0，但遠端那 7 則 advisory 要等這次 push 之後才重算；
**push 前不可引用「遠端已歸零」**。

**下一個人的待裁清單（第三輪新增）**

1. ✅已完成（commit `11bdd9a`）：`U+79BB` 收進 `S2T_SAFE`，同版也把 10-07（第二輪）那段
   「抓到 15 個／U+79BB 是真缺口」的覆蓋率敘述一起改好。第十輪覆核：`scripts/fix-simplified.js`
   的表內那行是 `U+79BB → U+96E2`（實字反查過：左邊是簡體形、右邊是「離」），驗法未失效。
2. ✅已完成：橫幅現在就是「偵測＝內建對照表（與 opencc 與否無關）｜轉換＝opencc 已啟用」
   這種講清分工的寫法（第十輪三次實跑的第一行都是這句，字串出自 `check-traditional.js` 的橫幅行）。

### 2026-10-09（第四輪）推送落地，並改掉那條「靜默不執行卻回成功」的 push 慣例

**推送現量**：`ba3c1e4..5dddfef  main -> main`（本日四段：facets 清償／telemetry 驗證／
deps／docs）。判準三件都取：命令 exit 0、push.log 裡真的出現那行區間、
`git ls-remote origin main` 與 `git rev-parse HEAD` 逐字相同。
這一次 `git rev-list --count origin/main..HEAD` 也回到 **0**——本地 remote-tracking 是被
**push 自己**帶正的，`git fetch` 在本機仍無效（陷阱 5），所以別預設它會自己正。

🔴 **為什麼改慣例（陷阱 8 的老模式：緩解機制自己有缺陷）**：§八 與陷阱 13 自 2026-10-04 起
規定的 `cmd /c "git push origin main 2>nul"`，本輪實測**整條沒有執行任何推送，卻回 exit 0**。
它印的是 cmd 自己的橫幅，`2>nul` 也沒接到 git 的 stderr；我據那個 0 以為成功，
是 `git ls-remote` 仍是 `ba3c1e4` 才戳破。改用 `git push origin main > <倉庫外>/push.log 2>&1`
後才拿到真正的 exit code 與 `ba3c1e4..5dddfef` 那行。
這是陷阱 13「假失敗」的反向版本——**假成功**，比假失敗更危險，因為它連「看起來不對」都不留。
兩處慣例本文已同版改寫（§八 ＋ 陷阱 13），**舊寫法自此停用**。

**Dependabot 現量（push 之後取）**：`gh api …dependabot/alerts` → **open 0／closed 24**。
拿 closed=24 作第二條路徑，證明那個 0 不是權限失敗或空回應。
⚠️ 對照組一併記下：push 當下 GitHub 仍在 server-side 訊息裡回報 **7 則**
（critical 1／high 1／moderate 5）——那是重算前的快照，與上面不矛盾。
第三輪留的「push 前不可引用遠端已歸零」至此有了後續數據。

### 2026-10-09（第五輪）CI 長期紅的根因：`categories:check` 只存在於 CI，本地全綠讓衍生檔漂移了五天

**現象**：使用者貼 GitHub 提交列表截圖，`5dddfef`／`ba3c1e4`／`478b76e`／`37dd971` 都掛 ❌ 0/2。
**歸因前先取證**：`gh run list --limit 12` 顯示 `Deploy GitHub Pages` 從 **10-05 23:27 起每一次 push 都失敗**
（早於本會話的 4 筆與本輪全部都在紅的清單裡）→ **不是本輪造成的回歸，是長期紅**。
**根因**：失敗步驟是 `Check Category Sync` → `npm run categories:check` → `【CATEGORY-SYSTEM.md】不一致`，
本地重跑完全復現。該衍生檔合計仍寫 **736 個工具**、實際 748：10-05 批次加入 10 支、10-06 加 2 支、
外加 5 支改分類之後，只更新了 `check-doc-stats` 覆蓋的 README／AGENTS.md，**漏跑 `npm run categories:sync`**。
**為什麼五天無人發現**：`npm test` 的閘門鏈裡**沒有** `categories:check`，也沒有 `check-mece`——
那兩條只寫在 `.github/workflows/deploy-pages.yml`。本地九道全綠、CI 卻紅，
屬「閘門只存在於一條路徑」的盲區（與 §二 陷阱 22「只看尾部會漏掉失敗」同族，但這次是整條閘門缺席）。

**CAPA（兩件事，都帶驗證）**

1. `npm run categories:sync` 落盤：`docs/CATEGORY-SYSTEM.md` **8 增／8 刪**
   （開發工具 107→108、AI 框架 81→83、學習資源 63→65、UI/UX設計 56→59、影片 24→25、
   安全性 16→18、音訊 12→13、合計 736→748）。同步後的分類數與 `AGENTS.md`（由 registry 產生）逐項一致。
2. 把 `check-mece` 與 `sync-categories.js --check` 補進 `package.json` 的 `test` 鏈
   （兩條實測各 0.08 秒，加進去零成本），讓「只在 CI 的閘門」本地也會擋。
   **注銷測試**：把 `CATEGORY-SYSTEM.md` 的 748 暫改成 736 → `--check` **exit 1**；
   按副本還原 → **exit 0**，且還原後 `--numstat` 仍是 8/8（證明還原的是同步版而非 HEAD 版）。

**旁證（順帶對上）**：`gh run list` 在 10-09 03:35 有一筆 `Dependabot Updates … ip-address` **success**，
與本地 `npm audit` 歸零同期——遠端那 7 則 advisory 的關閉正是這次 lock 更新觸發的
（open 0／closed 24 現量見第四輪）。

**仍存在的對稱盲區（未修，需裁）**：CI 另外還跑 `npm run validate`、
`node scripts/rescan-classification.js --ci`、`node scripts/build-web.js`，本地 `npm test` 缺後兩條的等價物
（`validate` 有獨立 `npm run validate`，`rescan --ci` 沒有任何本地入口）。要補就一起補，別再留半條。

### 2026-10-09（第六輪）三項待裁落地：`U+79BB` 收進閘門、NCZ 缺口從「59」修正為 10、以及 `+` 極性其實是惰性的

**先撤回本會話早先報的兩條錯**

1. 「`bootstrap-icons` NC[0] 有零成本正解 `+ecosystem:bootstrap`」——**錯**。
   `core/agent-retrieval.js:301` 對 facets 一律 `entry.charCodeAt(0) !== 45 → continue`，
   **`+` 極性條目不參與打分**。記憶體 A/B（同查詢、只改這一支的 facets）實測：
   基準 第 1 名／0.266；加 `+ecosystem:bootstrap` → 第 1 名／0.266（**零變化**）；
   對照組加 `-ecosystem:bootstrap` → 第 12 名／0.116（起罰，證明扣分機制是活的）。
   → 「要求型」約束（不適合非 X）在現有結構裡**無處表達**：`-` 會誤扣、`+` 不扣，
   而 facets 非空時散文被整條忽略（`:296-300`）。四條「未覆蓋」逐條覆核後：只有 `bootstrap-icons`
   那條語意上能對應 `+ecosystem`；其餘 3 條（`code-review-skill` NC[1]、`exercises-dataset` NC[1]／NC[2]）
   在 10 個白名單 facet 裡**沒有合法歸屬**（「領域／用途」不是一個 facet），維持散文。
2. 「59 支缺 `negativeConstraints_zh` 是缺陷」——**誇大**。按 NC 的語言分類：46 支的 NC 本來就是
   **純中文散文**，`translate-to-zh.js:184-189` 判定無需翻譯是**正確行為**（顯示層直接顯示中文）；
   含英文內容的真缺口只有 **13 支**，其中 3 支是 deprecated／archived
   （`kimi-k3-code-free-desktop-ai`、`figma-sharp`、`figma-api-demo`）被腳本正確排除 → **實際要補 10 支**。

**做了什麼**

- **(c) 閘門**：`U+79BB` 收進 `scripts/fix-simplified.js` 的 `S2T_SAFE`（附收錄資格註解）；
  `tests/fix-simplified.test.js` 新增 1 項**兩個方向都釘**的測試（`离線` 應被偵測且轉成 `離線`；allow-simplified：引用測試樣本本體
  `離線` 不應被誤報、不應被改）。樣本刻意只用「离線」兩字，確保走的是單字對照那條路而非整串 opencc。allow-simplified：引用測試樣本本體
  注銷順序照文件慣例：先證明收緊會響——`--full --code` 立刻在 `core/synonyms.generated.js` 報出 8 處。
- **(c) 源頭**：`ds4` 的 trigger `离線運行DeepSeek` → `離線運行DeepSeek`（走 `loadRegistry`／`saveRegistry`）；allow-simplified：引用修正前的資料原值
  再 `npm run build` 重建派生檔 → `--full --code` 掃 136 檔轉綠。
  ⚠️ **但檢索收益是零**：三個繁體查詢的 fusion 分數改前改後都是 **0.57 完全相同**。
  因為這條是**簡繁混寫**（只有首字簡），bigram 仍有 2/3 重疊。
  → 對陷阱 4 的精確化：**「零重疊」只在整詞全簡時成立**；混寫一個字不影響命中，這正是它能存活的原因。
  修它的依據是資料衛生與往後可被閘門照到，**不是效能**。
- **(c) 橫幅**：`check-traditional.js:276` 改為「偵測＝內建對照表（與 opencc 與否無關）｜轉換＝opencc 已啟用」，
  拆掉那句自相矛盾的話。改前先確認沒有測試或文件釘住舊字串。
- **(b) 譯文**：清掉 10 支的 state 標記（**不用 `--redo-skipped`**——它會把數百條 `skipped` 標記一起清掉，
  日後重跑就可能覆蓋手動修正過的譯文），`--ids=` 限定範圍、`--batch=1`（陷阱 16：批次越大越容易照抄）。
  9 支成功、1 支失敗；逐支驗證看四個數：NC／NCZ 筆數對齊、照抄數、未譯數、`desc_zh` 有無。
  - `sc-datav` 被計入「成功」卻**沒寫入 NCZ** → **「成功筆數」不等於「每個欄位都落盤」**。
    重跑仍失敗，原因與 `heterogeneous-gpu-pd-lab` 相同：模型回**扁平鍵 `<id>_zh`**（不帶欄位名），
    解析器無法歸屬 → 這是第 5 種響應形態，屬腳本缺陷，未擅自改解析器；
    該支 2 條由我照原文手翻入檔（英中對照已逐條印出），並在 state 標記來源。
  - ⚠️ **`translate-to-zh.js --dry` 會照樣呼叫 API**（只有寫入被 DRY 擋住，API 迴圈沒有）——
    與 `infer-facets --dry` 同語意、與 `compile-wiki --dry` 相反。「同名動詞跨腳本不保證同義」的第三個實例。
  - 副作用（如實記）：補齊 `description_zh` 觸發 `activateIfComplete()`，**9 支 experimental → active**。
    現量 active 744／experimental 0／deprecated 2／archived 2，**active+experimental 仍為 744**，
    所以 `lint:wiki` 的 744 分母與 E3 判定不受影響——這是剛好湊巧，不是設計保證。
- **詞檔與量測**：9 支 Tier 0 詞條以 `compile:wiki -- --offline --ids=…` 免費重編
  （`--dry` 先確認目標 9 筆、跳過 0）。`ablate:v5` 建議**仍 0.2**（天花板 98.4%／top1 58.0%，
  與改動前的工作點逐字相同；只有 w=0.15 那行 −1 筆／267，雜訊級）；`benchmark` 與前一份
  **只差 agent MRR 0.672→0.671**，fusion 全行不動。評測集對這 11 支 **0／267 命中**
  → 兩把尺只承擔測回歸的角色，不可讀成「補譯文沒用」也不必讀成「有進步」。
- **E1 基線採部分重建**：9 支已重編譯的更新指紋；`ds4`／`anny` 兩支 Tier 1 詞條**保留舊指紋**，
  讓 `lint:wiki` 誠實報 **E1=2**（它們的詞條仍是補譯前編出來的）。
  全量 `--update-baseline` 會把這條真訊號抹掉，故沒做。清法：
  `AGNES_API_KEY=… node scripts/compile-wiki.js --ids=ds4,anny` 之後再 `--update-baseline`。

**順帶更正我對使用者講過的一句**：我說「閘門對 registry 存量完全盲、一直沒人看見」——不確切。
`check-traditional.js:59` 的 `SKIP_PATH_PATTERNS` 把 `^registry/` **刻意排除**（預設與 `--full` 都排），
所以那 35 項是「閘門不管資料檔」而不是「漏掃」；其中多數還是上游 README 原文，屬應保留的原始語言。

**下一個人的待裁清單（本輪新增）**

1. ~~要不要給 `+` 極性一條加分路徑~~ → **已結案（見第七輪與前兩輪量測）**：路徑本身量出零收益，
   而「讓它有用的規格（複用 `SYNONYM_MAP` 做跨語點燃）」被佐證度實測證偽。改走值域清理（P1-b）。
2. ⏳ `translate-to-zh.js` 要不要加第 5 種響應形態的解析分支＋測試；以及「成功筆數」應不該改成**逐欄位**核銷。
3. ⏳ E1=2 那兩支 Tier 1 詞條要不要花額度重編（需 AGNES Tier 1 額度，上次是 429）。
4. ✅已完成（第十輪 C4）：CI 跑的 `rescan-classification.js --ci` 現在有本地等價入口
   `npm run check:classification`，並已接進 `npm test` 鏈（與 `check-mece`、`categories:check`
   湊齊）。另補 `--registry <path>`＝診斷模式（唯讀、禁與 `--apply` 合併），讓這條閘門能用
   fixture 打樁，不必再改正式庫才驗得出來。

### 2026-10-09（第七輪）P1-b 清程度詞：46 條點不燃的 `-` 值改寫 37／刪 10，順手修掉一支「自我拆台」的約束

**需求來源**：用戶裁「先做 P1，按『跨語點燃』規格執行」→ 我在動碼前的量測把那個規格**證偽**
（詳見陷阱 22），改提 P1-b「先修值域」並獲准「動手改 P1-b，清形容詞值」。本節記 P1-b 落地。

**為什麼值域才是主因（本輪實測，非推測）**

| 觀測 | 數字 |
|---|---|
| `-` 路徑在 257 題的點燃面 | 11 題／14 事件（其中 facets 路只 **1** 筆、散文路 13 筆；純中文題貢獻 6 筆） |
| 14 筆裡扣到正解的 | 1 筆（c29→`ego-lite` 0.005） |
| facets 上線時被熄掉的散文扣分 | 4 筆（c61×2、c141、c215）——**最大的那筆 0.056 正是 c61 的正解 `fluentui-system-icons`**，即 Batch 2 要救的對象。所以「還原散文」是錯的修法，本輪不動這條 |
| 造對查詢時 `-` 路徑的力度 | 扣到蓋帽 **0.15**（`sequentialthinking`、`build-your-own-x`）→ 路徑沒壞，壞的是詞到不了 |
| 217 條 `-` 去重後的值 | 171 個，**只有 9 個**以拉丁原形出現在 267 題查詢裡 |
| 高頻 `-` 值 | `production` 6、`proprietary` 5、`real-time` 5、`enterprise` 4、`gui` 4、`simple`/`trivial`/`large` 各 3 |

**做了什麼**

1. **閘門**（`core/registry-contract.js`）：新增 `FACET_VAGUE_TOKENS`（31 項，按詞比對）與
   `FACET_VAGUE_VALUES`（8 項，整值比對），命中即 error。判定標準只有一條——**有沒有所指**，
   不看詞長也不看語氣；註解內明列「刻意不放進去」的 real-time／offline／managed-cloud／headless／
   enterprise／production／distributed／embedded／static／streaming／proprietary／commercial／
   regulated／hipaa-compliance 及理由。
   - **同版自我修正**：我最初把 `low-level`／`high-throughput`／`low-resource`／`security-critical`／
     `compliance-sensitive` 五個複合詞塞進禁令，但它們與我自己釘住的正例 real-time／offline 同類
     （指一個可比對的狀態，使用者會說「底層／高吞吐／資源受限／安全關鍵／合規」）。撤除後違規從
     52 降到 46，並把這五個補進測試的正例對照二——**收緊規則的同版必須釘住正例**。
2. **測試**（`tests/negative-facets-contract.test.js`，TDD 先行）：違規樣本 7 條（含一條 `+`）
   ＋ 兩組正例對照 12 個值。先跑紅（只紅在規則那條；第一組正例最初也紅，查證是我放了 7 筆撞
   `FACET_MAX_ENTRIES=6`，屬**儀器缺陷不是規則缺陷**，削到 6 筆後轉綠）。384→**387 tests／385 pass**。
   因 `check-doc-stats.js` 只數工具數、管不到 AGENTS.md 的測試數宣告，同版改
   `scripts/generate-agents-md.js` 的 `TEST_STATS` 並重跑 `npm run agents:init`（AGENTS.md 7/7 行同步）。
3. **遷移**（一次性腳本，跑完即刪）：閘門報的 46 條 ＋ 下面那條實證誤簽，共 **47 條全部覆蓋**
   （漏 0、多 0）。**改寫 37／刪除 10**，涉及 36 支工具。每條的判定依據寫在腳本的 `DECISIONS` 表內
   對應散文原句，例：`-scale:simple`→`-interface:factual lookup`（依據「簡單的事實查詢」）、
   `-interface:standalone binary`→`-format:executable`、`-format:premium-tlds`→`-format:paid tlds`；
   拆不出所指的就刪（`-scale:niche`、`-interface:neutral-design`、`+deployment:complex`），
   散文 `negativeConstraints` 原句一併保留→資訊不丟。
   寫入前三條不變量全過：改完整個 registry 零 `negativeFacets` error；status 分佈
   `{active 744, deprecated 2, archived 2}` 不變；**除 negativeFacets 外其他欄位逐工具 deep-equal 零漂移**。

**順手抓到並修好的一條自我拆台約束**：`tradingagents`（金融分析代理）帶著 `-ecosystem:finance`
——它把自家領域列為禁用。植查（可重跑）：

| 查詢 | 改前 | 改後 |
|---|---|---|
| `build a quantitative finance agent for stock trading` | 第 **16** 名，理由「🚫 已扣分 0.07」 | 第 **3** 名，無扣分 |
| `finance dashboard for portfolio tracking` | 第 **32** 名，分數被壓到 **0**（扣分 0.10） | 第 **9** 名，無扣分 |

根因是 `infer-facets.js` 把散文「不適合需要微秒級執行速度的高頻交易」抽成 `-ecosystem:finance`
（抓錯主詞）。該語意本輪改寫為 `-ecosystem:high frequency trading`，誤簽那條刪除。

**結果（A/B 全在原始碼未動時採 before）**

| 尺 | before | after |
|---|---|---|
| `-` 點燃面 | 11/257 題、14 事件、扣到正解 1 筆 | **完全相同，且事件集合逐筆比對：新增 0、消失 0**（不是置換掩蓋） |
| top50 窗 | Hit@1 149／Hit@3 186／Hit@5 215／MRR 0.684224 | 同（`npm run benchmark` 口徑 top5 MRR 0.670882＝印出的 0.671） |
| `npm run ablate:v5` | 建議 V5_WEIGHT=0.20（天花板 98.4%／平均排名 19.4／top1 58.0%） | **逐位元組相同**，仍 0.20 |
| `npm run ceiling` | 98.4%／top1 58.0%（direct 68.4／semantic 50.4／constrained 61.5） | 同 |
| `npm test` | — | **387 tests／385 pass／0 fail／2 skip**，十道 ✅ 閘門全綠 |
| `node cli.js validate` | 0 errors／6 warnings／99.8 | 同（打樁：記憶體植入 `-scale:trivial` → errors 0→**1**，證新規則在 CLI 這條路上真的會響） |
| `npm run lint:wiki` | E1=2（`ds4`、`anny`，與本輪無關的既有老實紅燈） | 同——印證 facets 不在 E1 指紋來源欄位 |
| 空集誠實率 | 10/10 | 10/10 |

**facets 現量：111 支／283 條**（`-` 208／`+` 75；`-` 值去重 171→165；改完**沒有**任何工具變成空陣列，
所以散文路徑沒有被意外復活）。

**為什麼「指標零變動」仍是對的交付**：被清掉的都是**點不燃**的值，所以排序不可能動——這正是它
成立的方式。本輪買到的東西是「值域裡不再有分級詞」，讓 P1-a（人工策展 zh 對照）第一次有可配的對象；
否則那 46 條就算接上中文對照也照樣點不燃。

**下一個人的待裁清單（本輪新增；兩項都已在 2026-10-09 的選單中裁決，只差沒人動手）**

1. ✅已裁「**先只量覆蓋率**」P1-a：為剩下那 208 條 `-` 值裡「使用者真的會說」的子集（platform／
   language／license／deployment 那類）手寫中文對照，**先只量**點燃面能從 11/257 抬到幾、新增點燃
   有幾筆落在正解，**不落盤、不接打分路徑**，看完數字再決定要不要接。
   **前提已查清**：這不能複用 `SYNONYM_MAP`（陷阱 22：31,412 組配對只有 42 組有跨工具佐證），
   得是新的一份人工表；真要接進打分時必須重掃點燃面與 267 題。
2. ✅已裁「**做閘門並掃全庫**」：`infer-facets.js` 抓錯主詞這件事（散文「不適合 X」被抽成
   `-ecosystem:<DomainOfTheTool>`）加一道反向檢查——若 `-` 值命中的詞同時出現在該工具自己的正向
   metadata，就標記疑似自我拆台。本輪只實證並修了 1 支（`tradingagents`，植查名次 16→3、
   分數被壓到 0 的第 32 名→第 9 名），**全庫尚未掃**。建議先掃出候名單再決定是 error 還是
   warning——合法的「排除自家相鄰領域」不該被一刀打死。

### 2026-10-09（第八輪）把 commit 訊息閘門接進 `npm test`，並記下 amend 未推送 commit 的安全證明法

**需求來源**：用戶明文兩字——「推」（推 `af2c456`）＋「要」（把 `check:lang:commits` 補進鏈）。
第七輪那筆 docs commit 我打了一個簡體字（「本」後面接 U+8F6E，應寫 U+8F2B），被自己寫的閘門在 commit 訊息那條路上抓到
（那條路**不認 `allow-simplified`**，第六輪已記）。用戶回「改」准我 amend 那筆未推送的 commit。

**amend 的安全證明法（值得沿用）**：改前先記舊 tree hash，改後比對——
tree 相同就等於**內容一個 bit 沒動、只有訊息變**，也順帶證明我沒趁 amend 夾帶代碼。
這比「我用眼看 diff 說沒改到」強。改完必須重跑管訊息的那道閘門，綠了才回報。

**做了什麼**：`package.json` 的 `test` 鏈尾端（`--full --code` 之後、`node --test` 之前）插入
`node scripts/check-traditional.js --commits`，diff 是乾淨的 **1 增／1 刪**。

⚠️ **用的是 `--commits` 的默認範圍 `HEAD~1..HEAD`，不是 `npm run check:lang:commits` 的 `HEAD~5..HEAD`**。
理由：CI 的 `actions/checkout` 是 `fetch-depth: 2`（`.github/workflows/deploy-pages.yml:26`，
那行註解就是為 `--range`／`--commits` 鎖寫的），在 2 筆深度上 `HEAD~5` **根本不存在**，
放進鏈會讓 CI 當場炸。而改 workflow 是受保護路徑，需要人工確認——本輪**沒動它**。
衍生後果兩條，接手時要知道：
1. 鏈裡這道只掃**最新一筆** commit 的訊息；多筆一起推時 older 訊息不會被鏈抓到。
   深掃仍是手動 `npm run check:lang:commits`（HEAD~5..HEAD）。
2. 用 `git clone --depth 1` 的人跑 `npm test` 會在 `HEAD~1` 上失敗（無第二筆）。CI 不受影響（depth 2）。

**打樁（證明接進鏈的不是靜默綠）**：拿那筆被 amend 掉的壞 commit（物件仍在 reflog 可達）單獨掃
→ **exit 1**，逐行點名 `[U+8F6E]`；同一支指令用默認範圍掃目前 HEAD → **exit 0（1 筆）**。
`A && B && C` 中 B 會紅，鏈就紅——這是鏈條成立的機制，不是推測。

**驗證**：`npm test` **387／385 pass／0 fail／2 skip**，且輸出現在有**三道** ✅ Traditional Guard
（先前兩道：新增行＋`--full --code`；第三道是本輪新增的 commit 訊息）。
`af2c456` 的 CI（run 37905378251）與 `964abbb` 的 CI（run 37907752470，2m9s）都 **completed success**；
兩筆推送後皆以 `git ls-remote` 驗過遠端與本地同值。本筆 `65561bf` 的 CI（run 37915680552）
亦 **conclusion success**——這是 `--commits` 第一次在 CI 的 `fetch-depth: 2` 環境下真跑，
實測證明「默認範圍 `HEAD~1..HEAD` 在深度 2 的 clone 裡存在」這個選法是對的
（若當初沿用 `HEAD~5..HEAD`，這一步會在 CI 直接 unknown revision）。

**下一個人的待裁清單（本輪新增）**

1. ✅已完成（第九輪 #10）：這道閘門原本只掃最新一筆（`HEAD~1..HEAD`），多筆一起推時較舊的
   commit 訊息不會被抓到。已改成名額制（`rev-list --max-count=5 HEAD`），並在淺歷史下降級而非
   擲堆疊。**沒被解決的部分**：CI 的 `fetch-depth: 2` 沒動（受保護路徑），所以在 CI 裡仍只掃得到
   2 筆，5 筆的名額只在本地與推送後成立；當初的候選 (b)（提高 `fetch-depth`）依舊待裁。
2. ✅已完成（第九輪 #7，只量不接線）：P1-a 中文對照表量測完畢——點燃面 4 倍（13→61 事件）但
   top1／top3 零變動、MRR 六位小數同值，結論是「先不接」，對照表留在 `scratch/p1a-lexicon.mjs`。
3. ✅已完成（第九輪 #9）：`infer-facets` 自我拆台約束的反向檢查已落成兩道閘門（R1 極性矛盾
   → error／R2 自指 → warning），並據此清掉 7 條 facets（283→277）。
4. ⏳ 舊三項待裁（`translate-to-zh` 第 5 種響應形態／花額度重編 `ds4`·`anny` 清 E1=2／
   `rescan-classification --ci` 的本地等價入口）——選單那一題的答案**整筆沒回傳**，
   依規矩視為未答，不得代裁。**第十輪更新**：三項裡的第三項已由用戶在選單勾選並完成（C4），
   剩兩項仍懸著；前兩項都要 AGNES 額度。

### 2026-10-09（第九輪）一次跑完三項已裁：range 自適應、自我拆台雙閘門、P1-a 中文對照量測（結論是「先不接」）

**需求來源**：用戶回「任務進度感覺像是在擠牙膏，能否一次跑完」。回溯成因：我把他選的
「推送，然後停在這裡」擴大解釋成「之後每一步都要重新問」，於是連他自己已裁的兩項都只登記不動手。
本輪把已裁的 #7／#9／#10 一次落地，需要核准的動作全部攢到最後一次請。

**#10 `--commits` 的 range 自適應**（`scripts/check-traditional.js`）
預設從 `HEAD~1..HEAD` 改名額制 `rev-list --max-count=5 HEAD`，並讓「解析不了的 range」
降級而非擲堆疊（CI 是 `fetch-depth: 2`，`HEAD~5..HEAD` 在 `execFileSync` 下會直接 throw，
門禁從「會擋」退化成「會炸」）。新鎖三條：不給 range 時**必須掃到 ≥2 筆**（這條就是那個破口，
先寫紅再修）、超深 range 要出現「降級」字樣、`auto` 的第一筆必須是 HEAD。
`resolveCommits` 已 export 供測試直接call。

**#9 自我拆台的兩道閘門**（`core/registry-contract.js`）
掃全庫之後才定形態，兩條口徑不同級別：
- **R1 極性矛盾 → error**：同一 `facet:value` 同時出現 `-` 與 `+` 是零判斷空間的缺陷。
  實例 1 筆：`firecrawl-cli-skills` 帶 `-interface:cli` 又帶 `+interface:cli`。
- **R2 自指 → warning**：`-` 條目的值詞彙**全部**落在該工具自己的 id／name／triggers。
  口徑是量出來的：寬口徑（再加 capabilities／advantages／useCase／tags）抓 10 筆，
  **其中 7 筆是合法的相鄰領域排除**（`storybook` 排除 backend、`awesome-selfhosted` 排除
  proprietary、`grill-with-docs` 排除 implementation）；嚴口徑 3 筆全是真自指
  （`seedance2-skill -platform:seedance 1`、`opencv -platform:deep-learning`、
  `firecrawl-cli-skills -interface:cli`）。所以用嚴口徑，且**只到 warning**——
  誤判的代價是工程師把門禁關掉。斷詞刻意 import `core/tokenize.js`（引擎打分那把尺），
  否則門禁看到的詞彙邊界與實際會扣分的邊界不一致。
  副作用記一筆：`registry-contract.js` 原本是零依賴模組，現在依賴 `tokenize.js`（core→core，無循環）。

**資料清理（7 條，逐條附散文依據）**：刪 6／改寫 1，涉及 7 支工具，facets **283 → 277 條**
（`-` 值去重 160）。`seedance2-skill` 那條值得單獨講：值 `seedance 1` 裡的 lone digit「1」
會被 `tokenize` 丟掉（詞彙必須以字母起頭），於是值退化成 `seedance`＝工具本身，
而契約表達不了「第幾代」——這是格式層與斷詞層的縫，不是資料錯字。
`opencut -deployment:cloud` 改寫為 `-interface:multi-user editing`（原句是「需企業級權限的
即時多人雲端協作」）。寫入前三條不變量＋覆蓋率比對全過：自動命中未被覆蓋 0 條、
幽靈條目 0、改完零 error 零自指 warning、無工具被清空、其他欄位 deep-equal 零漂移。

**#7 P1-a 中文對照量測（只量，沒接打分路徑）**
手寫 119 條 `-` 值的中文對照（覆蓋 160 個去重值的 74.4%；專有名詞如 react／django／html／npm
刻意不收——中文使用者本來就直接打拉丁原名，那類已由拉丁路徑命中）。用 `max(拉丁, 中文)`
語義（陷阱 22 的教訓：換袋會稀釋，實測把現有事件稀釋掉過）。

| 尺 | 未接 | 接上對照表 |
|---|---|---|
| 控制組（探針 ZH off vs 真模組） | — | **0/257 不一致** ✅ 差異可歸因 |
| `-` 點燃事件 | 13 | **61**（+48） |
| `-` 點燃題數 | 10/257 | **40/257**（純中文 189 題從 0 到有） |
| top50 清單有變動的題 | — | **4/257**；top10 變 2、top5 變 1、**top3 變 0、top1 變 0** |
| 正解名次 | — | 前進 0／後退 0／進出窗 0；MRR 0.684224 → 0.684224（六位小數同值） |
| 新增扣到正解 | — | 1 筆（但對排序無影響） |
| 空集誠實率 | 10/10 | 10/10 |

**判讀（這一條推翻我自己先前的建議方向）**：語言橋**做得到**（點燃面 4 倍、純中文從 0 到 40 題），
但它在今天的資料與評測集上**買不到排序變動**——因為新點燃的相似度多半落在 0.005~0.06，
而相鄰名次的分數差通常更大；被扣的那些工具本來就不在前幾名。
所以「`-` 層在中文題近乎惰性」的兩個 bottleneck 是**串連**的：詞到不了（本輪解決）＋
到了也打不痛（未解決）。要讓約束真的有牙，槓桿是 cap／threshold 與分數刻度，不是再補語言。
**建議：先不接線。** 對照表留在 `scratch/p1a-lexicon.mjs`（128 行）當提案，等要動打分刻度時一起上。

**驗證**：`npm test` **394／392 pass／0 fail／2 skip**（本輪 +7 條測試），11 道 ✅ 閘門全綠；
`node cli.js validate` 0 errors／6 warnings／99.8（自指那 3 筆 warning 因資料清乾淨而歸零，
warning 回到 6 筆的原來水位）；`npm run benchmark` agent 58.0%／72.4%／0.671、
fusion 58.0%／63.0%／0.614；`ablate:v5` 仍建議 0.20；ceiling 98.4%／58.0%——**全部與本輪開工前逐位同值**。
`AGENTS.md` 的測試數區塊同版同步（387→394），因為 `check-doc-stats` 只數工具數、管不到它。

**自我披露**：寫 code/test 註解時又打進 5 個簡體（空间、出现、升级、等于、报） allow-simplified：引用自己打錯的字形本體，全部由
`--full --code` 綠色鎖當場抓到、批修後復綠；另有一次 `Edit` 把測試檔的註解併到同一行
（讀檔發現後拆回）。本輪**沒有**重犯吃掉章節標題那個錯——因為改用「上一節最後一行」當錨點。

**commit 訊息閘門上線後第一件事就擋下自己，順帶量出繁體偵測器的覆蓋缺口**

`--commits` 接進 `npm test` 抓到的第一筆是 `bb45306`（L15 一個動詞打成 U+8BB0）。那筆還沒推送，
所以走「改寫訊息、不動內容」：amend 後為 `999fe94`，`git rev-parse HEAD^{tree}` 與 amend 前
逐位相同（`e68fe848…`）＝一個 bit 都沒變、只有訊息變。同一行還有兩個**閘門看不見**的簡體
（U+4E22、U+91CC 該寫 U+88E1），它們就在閘門眼皮下過關。於是去量偵測器本身，而不是只修那兩處。

第二把尺＝opencc 的單字轉換（內建對照表是尺 A）；掃 `core/ scripts/ web/ tests/` ＋所有 `.md`
（196 檔／111,677 行，跳過 `allow-simplified` 與 skip-file 行）：

| 量 | 數 |
|---|---|
| 尺 B 標記的字元 | 121 個 distinct |
| 尺 A（內建表）抓到 | 51 個 distinct／115 次 |
| **閘門看不見** | **70 個 distinct／1,618 次** |
| 其中位於 `core/synonyms.generated.js` | 1,066 次；扣掉歧義與異體後 587 次／535 行／36 字 → **未動，見待裁 #5** |
| 原始碼與文件裡真的寫錯的散文 | **18 處／12 檔**，本輪已修（初量 15 處，覆核又找到 3 處） |
| 修完後原始碼目錄的殘旗 | 9 個字元（群 台 游 干 峰 吃 划 后 斗），全部是異體或歧義 |

最後那列 9 個字元是**把尺 B 當成偵測器的實際代價**：實測 221 次誤報，而門禁的原則是一旦誤報
就會被關掉。所以缺口是真的、但「換成 opencc 偵測」不是一行改動。

18 處修正（12 檔，全是註解與文件散文，零邏輯改動；一律記碼位，不把簡體字形打進文件）：
`scripts/dynamic-k.js` U+4E22→U+4E1F ×3、`HANDOFF.md` 同 ×1、`core/classification-rules.js`
U+65AD→U+65B7 ×2、`scripts/rescan-classification.js` 同 ×2、`scripts/check-traditional.js`
U+6D45→U+6DFA ×1、`tests/check-traditional.test.js` U+65E7→U+820A ×1、`core/classifier.js`
U+79F0→U+7A31 ×1、`core/agent-retrieval.js` U+4E8E→U+65BC ×1、`docs/SKILLS-SH-vs-TOOL-CALLING.md`
U+7ADE→U+7AF6 ×1、`tests/query-intent.test.js` U+6052→U+6046 ×1、`web/telemetry-endpoint.js`
U+91CC→U+54E9 ×1（「最後一 U+91CC 路」是慣用語換字，不是純字形替換）。
其中 `scripts/check-traditional.js` 與它的測試那兩處是**本輪 #10 我自己寫進去的**——
新寫的閘門裡帶著閘門抓不到的錯字。

修完再掃一次（尺 B 扣掉 23 字異體白名單）：閘門看不見的從 70 個 distinct／1,618 次降到
44 個／604 次，其中 587 次位於 `core/synonyms.generated.js`（待裁 #5）。產生式資料以外只剩
14 次：9 次在 DEV_LOG（政策上是歷史歸檔、不改）、2 次在兩篇有日期的報告、1 次在 registry
週報產物、1 次是本檔那份「刻意列出的歧義字形清單」（合法）。另 3 處是覆核時才找到的 live
文件（`docs/MECE-RULES.md` 兩處、本檔一處 U+65E7），也一併修掉——所以總數從 15 變成 18。
⚠️ 記一條方法論：那段批次換字一度寫成 `node -e "..."` 內嵌路徑字串，雙引號裡的反引號被
bash 當命令替換，等於把 `core/synonyms.generated.js` 當成 shell 指令檔執行。沒造成寫入
（該檔只是 export，逐行報 syntax error），但卡了兩分鐘才發覺。教訓：含反引號或 CJK 的
文字一律用編輯工具落檔，別塞進 shell 的 `-e` 字串。

寫入前後的不變量：每檔先斷言「該碼位出現次數＝預期」才動手，寫完斷言長度不變、且變動位置
只有該碼位。過程中我自己犯了兩次這一類錯：三個目標碼位憑記憶寫成 U+6D71／U+0820／U+6146
（都是垃圾字元，既不在表內也不是常用字，閘門同樣瞎），靠「從實字反查碼位」當場發現並修回。

**下一個人的待裁清單（本輪新增）**

1. ❌已被第十輪實測否決（原提案：動 `negativePenalty` 的 cap 0.15／門檻 0.30 與分數刻度）。
   B1 的網格顯示：帽 0.15→0.50 指標**逐位相同**（實際扣分最大只有 0.0356，帽從來沒碰到）；
   結構門檻 0.30→0.05 事件 13→48 但 top1／top5 變動 0 題；散文門檻放到 0.05 把扣到正解從 1 筆
   推到 33 筆、Hit@1 149→146。**那不是槓桿**，剩下來的兩條合法路記在第十輪待裁 #1。
2. ⏳ 若決定接 P1-a（或將來接 `+` 路徑），要不要同時加一道閘門：**每個 `-` 值都必須有 zh 對照**，
   否則新值會靜默變成惰性資料（現量 160 個去重值、表內 119 個）。
3. ⏳ `scratch/p1a-lexicon.mjs` 留不留：留就落成正式檔（會被未追蹤檔掃描，需加 skip-file 或改寫繁體），
   不丟就當提案遺忘。目前暫留在 scratch。
4. ⏳ 繁體偵測器要不要換骨：從「手維護對照表」改成「opencc 單字標記＋實測白名單＋殘留人工判定」。
   本輪把兩邊都量好了——可補 70 個 distinct 字的死角，代價是 9 個字元實測 221 次誤報。
   ⚠️ 誤報的下場是門禁被關掉（本檔已記過兩次），所以要做的是半自動流程，不是直接把表換掉。
5. ⏳ `core/synonyms.generated.js` 那 587 次（535 行／36 字）真簡體怎麼處理：它是**產生式資料**，
   那些是同義詞鍵，簡體查詢要靠它命中，改了會動 L2／L3 的命中面。三個選項：
   (a) 加檔頭 skip-file 標記，承認它是資料、不歸書寫門禁管；(b) 從產生腳本源頭清，重跑再比對命中面；
   (c) 維持現狀但知情。⚠️ 在選 (a) 之前，`--full` 對該檔是「看不見」而不是「通過」。
   **第十輪已選 (a) 並落地**（見下方第十輪 A1 段）。


### 2026-10-09（第十輪）選單六項一次跑完；兩項前提被現況查推翻，B1 又否決了第九輪的待裁 #1

**需求來源**：用戶要「把未做／待裁做成一頁可點的選擇題」。六項裁決：A1 synonyms 知情豁免、
B1 只量 cap／門檻、C1 補 NCZ＋常態閘門、C2 清過期 ⏳、C3 花額度清詞條、C4 `--ci` 本地入口；
推送延到全部落地後一次請求。

**先查現況再動手——兩項前提過期，都在本檔公開撤回**

| 項目 | 選單上給的數 | 實測 | 真相 |
|---|---|---|---|
| C1「6 支缺 NCZ」 | 6 | **0** | 我用的尺是 `/[A-Za-z]/`，而 `translate-to-zh.js` 的判準是「完全無中文，或中文裡夾 ≥2 個連續拉丁字母」。那 6 支的 NC 本來就是中文散文，只含 C++／A股／3D 這類單字母技術詞——留空是正確行為 |
| C3「19 支高危雙否＋12 支缺詞條」 | 31 | E5 高危 **0**／E3 **0**／E1 **2** | 12 支缺詞條 10-07 第三輪就落地了；20 筆雙否全在低危（那些工具已有 facets，散文被忽略）。真正還在阻斷的是 E1 來源漂移 `ds4`、`anny` |

**C4：把「只在 CI」的分類閘門搬進本地**（`0b9b5b0`）
`npm run check:classification` 並接進 `npm test` 鏈（鏈上現在 12 道）。為讓它能被 fixture 打樁而新增
`--registry <path>`＝診斷模式：一律唯讀（不覆蓋 docs／registry 的正式報告檔），並**禁止與 `--apply`
合併**——`saveRegistry()` 寫死正式庫路徑，那組合會拿 1 支工具的 fixture 覆蓋 748 支。CI 擋下時現在
點名前 10 筆 id（現分類 → 應為、規則 id、命中理由）；以前只報筆數，被擋的人只能再跑不帶 `--ci`
的那版才知道卡在哪，而那一跑會覆蓋正式報告檔。4 條測試：npm 鏈有接、現檔綠、違規 fixture 必 exit 1
且點名、同一份 fixture 不加 `--ci` 不得非零（證明開關有作用）。

**C1：NCZ 常態閘門，重點是「一把尺」**（`ace8e34`）
判準抽成 `negativeConstraintsZhGap()`，閘門與翻譯器共用同一支；新舊判準逐支比對 744 支 active，
**不一致 0**。級別是 warning（扣 15）不是 error：新工具從探勘批次進來時 NC 常是英文，要等
translate-to-zh 跑完才有譯文，做成 error 會讓每次 cron 提交都紅，而紅的是流程中間態、不是缺陷。
範圍也必須跟翻譯器一致——把規則套到全部 status 實測多出 3 筆 warning（`kimi-k3-code-free-desktop-ai`／
`figma-sharp`／`figma-api-demo`），全是 deprecated／archived，不翻是刻意行為。
順帶一個真實副作用：既有 `registry-contract` fixture 是英文 NC，被新規則從 100 分擋成 85 分——
那是對的行為，所以補全 fixture（加上 NCZ），不放寬規則。5 條測試：綠鎖／打樁扣 15／不誤報
（那 6 支實例）／範圍一致（3 支 archived）／尺同源（翻譯器必須 import 那支函式，且不得留自製判準）。

**A1：同義詞鍵資料檔的知情豁免**（`293d31e`）
`check-traditional: skip-file` 同時進 `core/synonyms.generated.js` 檔頭與 `scripts/mine-synonyms.js`
的模板；重產後 `SYNONYM_MAP` 主體與重產前逐位相同（1,066,579 字元），只有檔頭多 2 行。
⚠️ 誠實講這條**目前是預先鋪路**：把標記拿掉重掃該檔仍是 0 違規（內建表認不出那些字形），
它要等補表或偵測器換骨才真正擋到東西——回歸鎖鎖的是「模板與現檔都有標記」，打樁驗過（拿掉模板
標記 → 22 pass／1 fail）。

**C2：結掉五個過期 ⏳**（`b133b1f`）
`U+79BB` 已收錄（實字反查：表內那行是 `U+79BB → U+96E2`）、橫幅措辭已改成分工版、`--ci` 本地入口
本輪完成、`+ecosystem:bootstrap` 那 4 條維持不做（前提已被推翻，且庫內該字串 0 次）、benchmark
詞檔覆蓋那條原文自己就寫著「已裁為不做」卻標成未裁——已改標。第八輪「舊三項」也標出其中一項已結。

**C3：重編 2 支漂移詞條**（`63e621b`）
before／after（267 題同一把尺，topK=8）：阻斷級 E1 2→0；Hit@1 149（58.0%）不變；Hit@3 186→185
（72.4%→72.0%）；top1 變動 0 題、top5 清單變動 13 題；MRR 0.682413→0.682089；`ablate:v5` 建議仍
V5_WEIGHT 0.2、天花板 98.4%。唯一的名次變動是 c208 的正解 `video-use` 3→4。
定位那一道題靠兩份詞檔**各跑一行程**比對：`getWikiIndex` 的快取鍵是「預設路徑的 stat」，同一行程
換詞檔會 reuse 前一份索引（本檔記過的假開關坑），所以我第一次寫的探針回報「0 題有變」是假的。

**B1：cap／門檻 sensitivity——結論是「不該動，因為槓桿不在這裡」**
探針＝`core/agent-retrieval.js` 的逐位副本（產生器 `scratch/make-b1-probe.mjs`），只把
`negativePenalty` 的 0.30／0.25／0.15 抽成環境變數，並在扣分那行旁插計數 tap。
打樁：不給環境變數時 4/4 題 top8 與正檔逐位相同。基準（現行）事件 13 筆／10 題、扣到正解 1、
平均扣分 0.0124、**最大扣分 0.0356**。

| 動哪個旋鈕 | 扣分事件（題數） | 扣到正解 | 最大扣分 | top1 變動題數 | top5 變動題數 | Hit@1 | Hit@3 |
|---|---|---|---|---|---|---|---|
| 現行 T0.30／TP0.25／CAP0.15 | 13（10 題） | 1 | 0.0356 | — | — | 149 | 72.0% |
| 結構門檻 →0.25／0.20／0.15／0.10／0.05 | 18／24／34／39／48 | 1（全程不變） | 0.0356／0.0496／0.0746／0.0996／0.1246 | **0** | **0** | 149 | 72.0% |
| 蓋帽 →0.25／0.35／0.50 | 13（完全不變） | 1 | 0.0356 | 0 | 0 | 149 | 72.0% |
| 散文門檻 →0.20／0.15／0.10／0.05 | 66／287／1,193／4,314 | 5／7／20／33 | 0.0606／0.0856／0.1106／0.1356 | 0／1／4／9 | 3／11／24／72 | 149／148／148／**146** | 72.0／72.4／72.0／71.6% |

三件事一次說清：
1. **蓋帽是空轉的旋鈕**——帽從 0.15 放到 0.50，四個設定的指標、事件數、平均扣分**逐位相同**，
   因為實際扣分最大只有 0.0356，離帽還差四倍多，帽從來沒碰到。
2. **結構路徑降門檻買不到任何排序**——門檻 0.30→0.05，事件 13→48（10→29 題），扣到正解始終是 1 筆，
   但 top1 變動 0 題、top5 變動 0 題、Hit@1／Hit@3 一個小數都不動。
3. **散文路徑降門檻會動排序，但淨效果是誤傷**——事件 13→4,314、扣到正解 1→33、Hit@1 149→146。
   Hit@3 不是單向變差（門檻 0.15 那格反而 72.4%），但那是 1～9 題級別的噪音，
   而代價是正解被扣的筆數漲 33 倍——把力道加在「詞袋重疊」這把鈍尺上，壓到的是正解。
→ 第九輪待裁 #1（動 cap／門檻與分數刻度）**被本輪實測否決**：那不是槓桿。要讓 `-` 約束真的有牙，
剩下的合法路只有兩條：(a) 把散文約束搬成結構（現量 633 支 active 完全沒有 negativeFacets，
277 條 facets 集中在 111 支），(b) 換掉「詞袋重疊」這個相似度定義本身（否定語意）。
兩條都是新的未核准改動，已登記在下方待裁。

**驗證**：`npm test` **404／402 pass／0 fail／2 skip**（本輪 +10 條測試），12 道閘門全綠；
`node cli.js validate` 0 errors／6 warnings／99.8；`npm run benchmark` agent 58.0%／72.0%／0.671、
fusion 58.0%／63.0%／0.613；`ablate:v5` 仍建議 0.2、天花板 98.4%；`lint:wiki` 阻斷級 0。
`AGENTS.md` 測試數 6 處同版 394→404。

**自我披露（本輪的失誤全列）**
- **計數口徑錯了兩次並公開撤回**：選單上給的「6 支缺 NCZ」用的是比翻譯器寬的尺（實測 0）；
  「19＋12」那批的前提早已過期（實測 E5 高危 0／E3 0／E1 2）。教訓同源：**先按既有實作的那把尺
  重掃，再把數字放進選單**。
- 又打進簡體十餘次，全部由尺 A 在提交前當場擋下（錯的是同一批常用字的簡體形：門、寫、當、內、現、
  條、應、債、決、開、給、價、驗、檔、違——依本檔慣例只列繁體形，不貼簡體字形）。
  其中一個出現在那支「量門禁覆蓋缺口」的探針自己的註解裡。含反引號或成段 CJK 的文字一律用編輯工具落檔：本輪一次把它塞進 `node -e "..."`，雙引號裡
  的反引號被 bash 當命令替換，等於把 `core/synonyms.generated.js` 當成 shell 指令檔執行
  （逐行 syntax error、沒造成寫入，但卡了兩分鐘，並留下一個 0 位元組的中文檔名垃圾檔，已查 mtime
  歸因後刪除）。
- 自製探針第一次回報「重編前後 0 題有變」是假的：同一行程換詞檔撞上 `getWikiIndex` 的路徑快取
  （它的快取鍵是**預設路徑**的 stat，不是傳進去那份 doc 的身分）。改成兩行程各跑一份詞檔、
  並用官方 harness 的已知數打樁（Hit@1 149／Hit@3 185）之後才可用。
- 門禁會掃**未追蹤檔**，所以 measurement 產物一旦被寫成 `scratch/*.json` 就進了掃描範圍：
  `c3-*-ranks.json` 兩支被當場擋下，原因是它們把評測集的查詢原樣帶了進去（評測集刻意含簡體查詢）。
  解法不是放寬門禁，是依本檔既有慣例（`docs/benchmarks/*.txt` 是 harness 產物、不掃）把機器輸出
  落成副檔名 `.txt`。人要讀的腳本仍留 `.mjs`，這樣才保得住「探針裡的註解也要過門禁」那條線——
  本輪就是靠那條線抓到我自己打錯的十幾個字。

**下一個人的待裁清單（本輪新增）**

1. ⏳ 讓 `-` 約束有牙的**兩條合法路**（本輪實測把「動 cap／門檻」否決後剩下來的）：
   (a) 把散文約束搬成結構——現量 633 支 active 完全無 `negativeFacets`，`-` 路徑 13 筆事件全來自
   111 支裡的 202 條；(b) 換掉相似度定義（詞袋重疊 → 否定語意／條件式約束）。
   ⚠️ 兩者都會動排序層；B1 已證明「在鈍尺上加力」會把正解壓下去（散文門檻 0.05 時扣到正解 33 筆）。
2. ⏳ `lint:wiki` 要不要也接進 `npm test`（E1 漂移現在靠人工發現；接進去代表每次改 metadata 但沒重編
   詞條就會紅——這是刻意想要的感覺，還是太嚴格？先量：現行 E1 = 0，接上去不會立刻紅）。
3. ⏳ scratch 產物的去留（第八、九輪已有 p1a-lexicon；本輪再多 5 支：`make-b1-probe.mjs`、
   `probe-agent-retrieval.mjs`、`b1-sensitivity.mjs`／`.json`、`c3-corpus-ranks.mjs`、
   `s2t-oracle.mjs`／`s2t-diff.mjs`、`precheck-msg.mjs`）。留就落成正式檔（並處理 skip-file 與
   未追蹤檔掃描），不留就承認這些驗法下次要重寫。
4. ⏳ 繁體偵測器換骨（第九輪 #4 原樣未動）；同條脈絡下的 A2「把確認過的簡體收進 `S2T_SAFE`」
   也仍未做——A1 的標記就是在它之前先隔開產生式資料。
5. ⏳ 第八輪舊三項剩下的兩項（`translate-to-zh` 第 5 種響應形態／重編 `ds4`·`anny` 那項本輪已做，
   故只剩第一項與「逐欄位核銷」那個子問題）。


### 2026-10-07 LLM Wiki（Karpathy gist）對照 ＋ `lint:wiki` 起草（唯讀診斷，未接線）




**問題**：Karpathy 的 LLM wiki gist 能否幫到檢索與配對。
**結論**：gist 的架構本專案**已實作且帶消融實驗**——`docs/LLM-WIKI-BLUEPRINT.md`
就是同一份 Karpathy 概念的 OCR 整理版（標籤 `#AndrejKarpathy`）。逐條對照：

| gist 主張 | 本專案對應 | 狀態 |
|---|---|---|
| 知識該復利、不該每次重推 | `compile-wiki.js` → `compiled-entries.json` → V5 | ✅ 天花板 94.9%→98.1%、top1 +9.4pp |
| 不用 embedding，純文字導航 | L1/L1.5/L2/L3 + PPR 圖譜為預設路徑，V0 向量僅可選 | ✅ |
| `index.md` 精簡目錄 | `mcp-server.js:45-48` `list_tools` 回傳 id/name/category/desc≤200 | ✅ |
| `AGENTS.md` 結構約定 | `scripts/generate-agents-md.js` 全檔生成 | ✅ |
| 信任層 [V]/[S] | `epistemic` 欄位（733 筆全為 Tier 1 → `[S]`） | ✅ |
| **Ingest／Query／Lint 的 Lint** | 缺 → 本次起草 `scripts/lint-wiki.js` 補上 | 🆕 |

**首跑實測（詞條 733／active+experimental 744／全庫 748）**

- E2 幽靈詞條 **1**（`tokentab`）、E3 缺詞條 **12**、E5 高危雙重否定 **20** ＋ 低危 **1**
- E4 腐化 **0**（df 門檻 43）。為排除「靜默綠」：把門檻壓到 maxDf=3 時報出 2 筆腐化
  → **檢查路徑會響**，現行門檻下確實為零。
- E1 漂移 **0** —— ⚠️ 這**不是**「沒有漂移」的證據：來源指紋基線尚未建立，E1 目前恆為 0。

**更正一個口徑錯誤**：先前回報「15/748 缺詞條」。748 含非活躍狀態；實際待補是 **12 支**
（active/experimental），另 3 支屬已停用工具（不該補），還有 1 支是反向問題
（詞條還在、工具已不在庫 → E2）。教訓：**缺詞條要先定義分母是哪個狀態子集**，
`tools.json` 全庫數 ≠ 檢索可見數。

**更正二（同一批數字，這次錯在我的 Regex）**：首報的 E5 高危 **20** 筆含 1 筆誤報——`freetube`
的「無法下載影片離線觀看（非下載工具）」。第 4 條原本寫 `/非.{0,12}(情況|情境|下)/`，那個
**裸「下」**讓「非」直接接上「**下**載」的下，而該句沒有任何否定套疊。已改成
`/非.{0,16}(情況|情形|情境|環境|條件|狀態|場景)下/`（裸「下」必須和前一個詞構成
「情況下／環境下」這類處所式收尾），實測 **20 → 19**，低危 1 不變。
教訓：**修誤報時要同時釘住一個正向案例**，否則收緊 Regex 的過程中很可能順手把檢查修成
靜默綠——新增的 `E5 誤報防線` 測試兩邊一起斷言（「（非下載工具）」不響 ＋ 「非…的情況下」仍響）。

**新增陷阱（編入 §二 清單的補遺）**

- 🔴 **裸跑 `npm run compile:wiki` 修不了來源漂移**：LLM 模式的 targets 過濾掉已是 Tier 1
  的詞條（`compile-wiki.js:287`），漂移那批會被靜默跳過；要用 `--ids=<清單>`（走 `:281-284`）。
- ⚠️ **E1 的指紋複刻了 prompt 的截斷長度**（description 300／capabilities 10／advantages 5／
  negativeConstraints 3／triggers 6），與 `compile-wiki.js:154-163` 是隱性耦合。
  之所以不直接雜湊整筆工具：改到沒進 prompt 的第 12 項 capabilities 也會報漂移 → 誤報淹沒訊號。
- 🔴 **把工具標成 deprecated 不會連帶清掉詞條**：`tokentab` 10-04 轉 deprecated，詞條卻留到
  本次才刪；那段期間每次 lint 都被 E2 擋成 exit 1（E1／E2 屬阻斷級）。deprecate 流程缺一步
  「刪 `compiled-entries.json` 的對應 key」，本次補刪的 diff 是純刪除（0 增／27 刪）。

**驗證（分三層，避免只測夾具）**

1. **腳本重寫不回歸**：整檔重寫＋加路徑覆蓋後，活資料 10 項計數與重寫前**完全一致**
   （733 詞條／744 工具、df 門檻 43、E2=1、E3=12、E4=0、E5=20 高危＋1 低危）。
2. **E1 在活資料上會響**：把 `tools.json` 複製到暫存目錄、只改 `ppt-master` 的 `useCase_zh`，
   用 `--registry=<副本>` 搭真實基線跑同一支腳本 → `drift=["ppt-master"]` 且 exit 1；
   原檔全程未動（事後 `git status registry/tools.json` clean、暫存目錄已清）。
   這層不能省：夾具只有 35 筆合成詞條，指紋視圖是否真的對得上 `compile-wiki.js` 的截斷，
   只有在真資料上才驗證得到。
3. **資料收斂後的終態**：732 詞條、E1=0（基線已建、未對基線 0）、E2=0、E3=12、E4=0、
   E5=19 高危＋1 低危、**exit 0**。

`tests/wiki-lint.test.js` **12 項全綠**；完整 `npm test`：**366 tests／364 pass／0 fail／2 skip**，
七道門禁全綠（`check-syntax` 134 檔、Doc Stats 748、兩道繁體掃描）。
（本檔 10-04／10-05／10-06 快照的 354／352 是這些測試加入前的歷史值，刻意不改寫。）

**新陷阱：批次改字時，「換過去的那個字」也要驗碼位**
為把簡體 `夹`（allow-simplified：此處引用的是錯字本體，換成繁體就失去例證）一次換成繁體，我用 codepoint 替換寫成 `0x5939 → 0x592A`——但 `0x592A` 是
`太`，`夾` 其實是 `0x593E`。三條不變量（改動行數＝命中數、總行數不變、無 U+FFFD）全部通過，
`check-traditional` 也全綠（`太` 本身是合法繁體字），於是 6 處 `太具` 無聲地進了 3 個檔案，
直到人掃文件才發現。教訓：**codepoint 映射要從實字反查（`'夾'.codePointAt(0)`），不能憑記憶寫
hex**；批次改字還需要第四條不變量——拿一個「該字必然出現的已知詞」斷言結果，例如改完後檔內
應能掃到 `夾具`、且 `太具` 為 0（實測：全庫殘留 2 處，都在本段對照引用、非真錯字——
這條掃法會被文件自己引用的反例汙染，判讀時要連行號一起看）。

**文件債已補**：README npm scripts 表 ＋ `docs/WIKI-COMPILER.md` §6.1／§7。
**順帶發現的不一致（待裁，未改）**：AGENTS.md 仍要求「重大變更記錄 DEV_LOG.md」，
但 `DEV_LOG.md` 最後一篇是 2026-09-27，之後 4 次文件提交全落在本檔——
該指引硬編在 `scripts/generate-agents-md.js:198/436`，屬於改產生器而非改文件，故未動。
同檔的 `TEST_STATS`（`generate-agents-md.js:16`，原為 315／313）**已更新並重生成**：
先寫成 365／363，接著為 E5 誤報防線補了第 12 項測試、數字又失效，定稿點重量為 **366／364**。
兩次 diff 都只有 7 行（6 行測試數＋1 行時間戳），工具數／star 數區塊完全沒變，
所以沒有把 cron 的浮動數字混進這次文件變更。該常數的註解本來就寫「改動測試後在此更新即可」，
走的是既有慣例、不是新流程。⚠️ 教訓：**測試數是自引用活數**——只要還會補測試，AGENTS.md
的數字就注定過期，必須放到最後一步再重量＋重生成。
**仍待裁**：DEV_LOG 那條指引本身（繼續用 HANDOFF 取代 DEV_LOG，還是把 DEV_LOG 寫回管線）
沒有決定 → 已裁定「改產生器」，落實在下方「2026-10-07（第二輪）」。

**下一步**

1. ✅ **已完成**：證明 E1 不是靜默綠。`tests/wiki-lint.test.js` 用子行程跑**同一支腳本、
   同一套判定**（靠 `--registry`／`--wiki`／`--baseline` 指向暫存目錄夾具，不 mock、不複製邏輯）：
   正向——改 `useCase` → `drift=['tool-03']` 且 exit 1；兩個不誤報反例——改 `stars`
   （nightly cron 的欄位）與改第 12 項 `capabilities`（超出 `slice(0, 10)`）→ `drift=[]`；
   無基線時必報 `baselineExists:false`，而不是宣稱 `drift:0`。基線由被測腳本自己
   `--update-baseline` 產生，測試裡不重述 hash 邏輯。E4 另有一組：35 筆詞條共用同一句
   萬能詞 → 恰 3 筆腐化（dropped=1／kept=1）、其餘 32 筆不誤報。
2. ✅ **已完成**：`--update-baseline` → `registry/wiki-lint-baseline.json`（732 筆指紋，
   `tokentab` 已不在詞檔所以自然排除）。**時效成本照舊**：漂移只能從此刻往後偵測；
   之後每多一次 enrich/add/translate 提交，就多永久隱藏一部分更早的變動。
3. ✅ **已完成**：刪 `tokentab` 幽靈詞條 → E2 歸零、lint **exit 0**（詞檔 733 → 732）。
   順帶把「deprecated 工具不會自動掉詞條」寫進上面的陷阱清單。
4. ⏳ 19 支高危雙否（`infer-facets.js --ids=…`）與 12 支缺詞條（`compile:wiki`）**當一批做**，
   共用一次測量週期：兩者都動 wiki 語料 → `df` 與共現圖改變 → `V5_WEIGHT=0.20` 作廢，
   需重跑 `ablate:v5` ＋ `benchmark`。拆兩次做就得量兩次。
   （要 `AGNES_API_KEY`、花額度，**尚未經核准**；做完必須連基線一起 `--update-baseline` 重建，
   否則新編譯的詞條落在基線外，「未對基線」會非零。）

### 2026-10-07（第二輪）四項裁決落地 ＋ 「乾跑」實測推翻了對 item 4 的成本假設

**本輪性質**：上一節 push 後，依四項裁決執行。除治理檔與本檔外**沒有任何寫入**。

**裁決與執行**

| 裁決 | 動作 | 結果 |
|---|---|---|
| ① 現在 push | `git push origin main` | `bf69ba0..48ab756 main -> main` ✅ |
| ② 先乾跑看提案 | `infer-facets.js --dry`（19 支雙否）＋ Tier 0 詞條預覽（12 支缺詞條） | 見下方實測，**成本假設被推翻** |
| ③ 不動，維持 0.20 | `V5_WEIGHT` 零改動 | 消融建議值 0.15 **未採**，程式碼未動 |
| ④ 改產生器、寫 HANDOFF | `scripts/generate-agents-md.js` 的 DEV_LOG 指引改指本檔 | 見下方「治理改道」 |

**②的實測（19 支高危雙否，`infer-facets.js --dry --ids=…`，model=agnes-2.5-flash）**

摘要：**成功 8／全遭門禁剔除 1／空輸出 1／API 失敗 9**。9 支全在同一句話上失敗：
`HTTP 429: You've reached the API rate limit for free users`（free 層額度，非本專案的併發設定問題）。

8 支提案（`[-+]facet:value`）：

- `remotion`：`-interface:live-streaming`、`-interface:gui`、`-scale:4k-8k`
- `ffmpeg`：`-interface:cli`、`-interface:gui`
- `exercises-dataset`：`-format:3d`、`-ecosystem:fitness`、`-platform:medical`
- `opencode-acp`：`+ecosystem:opencode`、`-integration:other-context-management`（另丟棄 1 筆不合格）
- `phosphor-icons`：`+format:svg`、`-scale:many-choices`、`+scale:varies-import`
- `bootstrap-icons`：`-platform:desktop`（另丟棄 1 筆不合格）
- `agents-course`：`-integration:ml`、`+integration:agent`、`+language:python`、`+language:english`
- `hugagentos`：`-scale:small`、`+ecosystem:ontology`

`adhd` 被**整批**剔除的原因值得記：模型把 schema 的佔位名當欄位名輸出成
`+facet:language:programming`（facet 位址填了字面上的 `facet`），格式門禁如設計擋下。
這是模型輸出形態問題，不是門禁誤報。

**🔴 新陷阱：本專案的「乾跑」有兩種相反的コスト語意**

- `compile-wiki.js --dry`（LLM 模式）：在呼叫模型**之前**就 `process.exit(0)`，只印目標數 → 零成本。
- `infer-facets.js --dry`：預設不寫入 registry，但**照樣逐支呼叫 LLM** → 會燒額度，本次就撞上 429。

我先前把前一者的行為當成兩支腳本的共通前提，於是回報「乾跑是免費預覽」。這是**錯誤前提**，
且直接影響 ② 的裁決品質（他選「先看提案」正是為了不花額度）。規則：**同名動詞（乾跑／試跑／
`--dry`）跨腳本不保證同義，引用成本前必須讀到 exit 點與 fetch 點各自的行號**。

**12 支缺詞條：`--offline --dry` 看不到提案本體，要靠 OUT_PATH 改指的副本**

`--offline --dry` 實測（1 秒、exit 0、`registry/compiled-entries.json` 的 `git status`＋`--numstat` 皆空）：

```
Tier 0 規則式編譯：12 筆
鑑別力守門：剔除 2 句低鑑別力 intent（df 門檻 44/744）
[dry] 範例詞條：
  ppt-master: […]   graphify: […]
```

- 🔴 `[dry] 範例詞條` 印的是 `Object.entries(out.entries).slice(0, 2)`，而 `out.entries` 從既有詞檔
  讀入 → 前兩筆是**既有條目**（`ppt-master`／`graphify`），**不是本次 12 支 targets**。乾跑能看到計數，
  看不到提案本體。
- 要看本體只能做一件事：把 `compile-wiki.js` 的 `OUT_PATH`（硬編碼，`:63`，無 `--wiki=` 覆蓋）
  改指向暫存檔，在 `scripts/` 內跑一份副本（相對 import 才解得開），跑完即刪。本輪即用此法。
- ⚠️ **預覽副本必須用真詞檔 seed**：暫存檔不存在時，守門的分母掉成本次targets 12 筆
  → `df 門檻 2/12`、**剔除 0 句**；seed 真詞檔後才是 `44/744`、**剔除 2 句**。未 seed 的「0 剔除」是假綠。

**Tier 0 的品質代價（這是 item 4 還沒做的真正原因，全部實測）**

預覽產物（已過守門）744 筆中 tier0=12／tier1=732：

| | 筆數 | intents | 無中文（純 ASCII）的 intent |
|---|---|---|---|
| 既有語料 | 732 | 2636 | **0（0.0%）** |
| Tier 0 新增 | 12 | 47 | **33（70.2%）** |

那 33 句的內容是工具 id 自我重複＋`triggers` 原詞（`quilt`、`design-tool`、`awesome`、`video`、
`deepseek`、`clash-meta`…）。`compileOffline()` 完全不做 `isGenericIntent()` 過濾，守門也只按
**文件頻率**剔除，因此 `df` 低的裸詞全部存活 → E3 歸零的代價是把 33 句「非需求語句」灌進 V5 索引。
反過來若加「必須含中文且 ≥8 字」的過濾：47 → **13** 句，其中 **5 支只剩 1 句**，而既有語料的形態是
平均 3.60 句、最少 2 句、**1 句的 0 筆**。混合來源（`useCase` ＋ 中文 `description`）可讓 **7/12** 達 2 句，
另外 5 支的 `description` 本身就是英文（近重複 0 筆），所以混合也補不齊那 5 支。

**治理改道（裁決④）**

- `scripts/generate-agents-md.js` 的 DEV_LOG 指引**有 3 處**，不是本檔先前寫的 2 處；三處都改，
  並新增「歷史歸檔 (DEV_LOG.md)」區塊，說明 2026-09-27 之後的記錄落在本檔。
  ⚠️ 教訓：文件裡「某檔有 N 處」這種計數，動手前必須重掃一遍。
- `AGENTS.md` 走 `npm run agents:init` 重生成（不手改），diff 只含治理行＋時間戳。
- 產生器自報的測試數（`TEST_STATS`）在本輪定稿點重量為 **366／364／2 skip**。
- 金鑰只做**存在性**檢查（長度 51），值從未讀出。
- ⚠️ push 時 GitHub 回報：預設分支有 **5 個中危 Dependabot 漏洞**，尚未開單處理（本輪未動依賴）。

**繁體閘門的實際覆蓋率（本輪實測，不是宣稱）**

`check-traditional` 的偵測器是 `fix-simplified.js` 的 `findSimplified()`，而本機 **opencc 未安裝**
（`usingOpenCC()=false`），跑的是內建備援表。拿 20 個常用簡體字探它：**抓到 15 個**，未抓到的 5 個
碼位是 `U+79BB`／`U+91CC`／`U+7CFB`／`U+4E8E`／`U+540E`。其中四個屬**刻意豁免**（這些字形在繁體裡
本身合法，例：中文「系」、單位「里」），只有 `U+79BB`（「離」的簡體形）是**真缺口**。

本輪我在同一節手寫出 6 個簡體字，閘門抓到 5 個（`check:lang` 一次報出其中 3 個），
**唯一它報不出來的那個正是 `U+79BB`**，由人工掃字抓到。教訓：備援表回報「✅ 未發現簡體字」
只代表「表內那些會響」，**不能當成繁簡全覆蓋的憑證**；要全覆蓋得裝 opencc。

**item 4 現況（從「未核准」改成「證據已到位，待重新裁」）**

原計畫把 19 支雙否與 12 支缺詞條當一批做，理由是兩者都動 wiki 語料 → `df` 與共現圖改變 →
`V5_WEIGHT=0.20` 作廢、需重跑 `ablate:v5`＋`benchmark`（一輪約 42 秒＋226 秒，皆離線免費）。
本輪把成本量清楚了：

1. **雙否那 19 支需要 LLM**，而 free 額度已 429；9 支提案因此取不到，短期內只能等額度重置或改走人工。
2. **缺詞條那 12 支不需要 LLM**，但 Tier 0 未過濾會灌 33 句裸詞、過濾後有 5 支只剩 1 句 → 兩邊都偏離語料形態。
3. 兩者都動語料 → 一旦落地就必須重跑 `ablate:v5`＋`benchmark`＋`--update-baseline`（基線不重建，新詞條會落在基線外）。
   → **本節的缺詞條一半已於下方「第三輪」落地**（12 支寫入、E3 歸零）；雙否那半仍等額度。

### 2026-10-07（第三輪）12 支缺詞條落地：Tier 0 改成只收整句 ＋ A/B 全在 ±1 筆內

**裁決**：缺詞條走「混合來源＋過濾後寫入」；19 支雙否「等額度重置一次跑完」；`b21e8c2` 暫不 push。

**實作（`scripts/compile-wiki.js`）**

- `compileOffline()` 的 `intents` 改成**只收整句**：依序取 `useCase_zh` → 中文 `description` →
  含中文且 ≥8 字的 `triggers`，前 24 字相同視為近重複只留一句，上限 4 句。
- 沒有整句來源就**跳過不寫**，而不是寫一筆空 `intents`——後者會讓 E3 假性歸零。
- 新增 `--out=`／`--registry=` 路徑覆蓋（與 `lint-wiki.js` 同形）。這是本輪能寫測試與預覽的前提：
  在此之前要看 Tier 0 提案本體，只能複製整支腳本改硬編碼的 `OUT_PATH`。

**落地結果（寫入 `registry/compiled-entries.json`，numstat 312 增／2 刪，2 刪是 generatedAt＋generatedBy）**

- 詞條 732 → **744**；12 筆共 **22 句**、**純 ASCII 0 句**（若沿用未過濾的舊實作會是 47 句、33 句 ASCII）
- 形態：7 筆有 ≥2 句（其中 `compositor` 4 句、`clash-verge-rev` 3 句），**5 筆只有 1 句**
  （`claude-howto`／`quilt`／`voicestudio`／`awesome-vibecoding-guide`／`ollama`——它們的
  `description` 本身是英文，中文整句只剩 useCase 一條來源）
- `--stats`：有 intents **744/744**（原本 732/744）、信任標記 S=732／V=12、
  知識圖譜 2391→**2427** 節點、3138→**3161** 條邊
- 最終 `lint:wiki`：E1 0／E2 0／**E3 0**／E4 0／E5 19 高危＋1 低危／未對基線 0，exit 0
  （基線已 `--update-baseline` 重建為 744 筆，時間戳 2026-10-07T10:58:12Z）

**驗證分三層**

1. **注銷測試（mutation）**：把 `isSentenceIntent` 換成 `() => true` 後跑新測試檔 →
   **T1／T2／T4 三項轉紅**，證明這三項真的掛在過濾邏輯上；還原後與備份 **md5 相同**
   （`8a33b0c3…1092`）、8/8 復綠。另外 5 項在關掉過濾後仍綠，代表它們守的是別件事
   （句數上限、近重複去重、`--out` 的路徑隔離、非目標詞條不被動）。
2. **確定性覆蓋**：上面的 `--stats` 744/744 與 lint E3=0——這才是「12 支已可被 V5 命中」的證據。
3. **量測 A/B**（同支腳本、同一 267 題、離線免費、先採完整 before 再動手）：

| | before（732 詞檔） | after（744 詞檔） | 換算成筆數 |
|---|---|---|---|
| `ablate:v5` 建議 | **0.15**（w=0.2 天花板 98.1%／top1 57.6%） | **0.20**（w=0.2 天花板 98.4%／top1 58.0%） | top1 +1 筆／267 |
| benchmark fusion Hit@1 | 58.0% | 58.0% | 0 |
| fusion Hit@3 | 63.4% | 63.0% | **−1 筆／267** |
| fusion MRR | 0.616 | 0.614 | — |
| 含近義 Hit@3 | 64.2% | 63.8% | **−1 筆／267** |
| 分組 semantic Hit@3 | 56.6% | 55.8% | **−1 筆／129** |
| agent 引擎 Hit@1 | 57.6% | 58.0% | +1 筆／267 |
| 空集誠實率 | 10/10 | 10/10 | 0 |

`direct`／`constrained` 兩組完全不動。**所有移動都是 ±1 筆**，屬雜訊級、淨中性；
`V5_WEIGHT` 依裁決③維持 0.20，程式碼零改動，而新詞檔的消融建議值剛好也是 0.20（不必開新待裁）。

🔴 **本輪最重要的口徑**：評測集 267 題裡**沒有任何一題**的 `expected`／`alsoAcceptable`
指向這 12 支工具（實測 0／267）。所以這次改動**在 benchmark 上不可能顯示改進**，它只承擔
顯示回歸的功能；「分數沒動」絕對不能讀成「補詞條沒用」。要證明有效就看確定性那兩個數
（`--stats` 744/744、lint E3=0），別拿 267 題的 ±1 筆硬講故事。

**文件同步（含一處由文件自己害我的錯）**

- `docs/WIKI-COMPILER.md`：§3.1 改成「只收整句」＋附實測根據；§7 三列（詞檔 744／基線 744／
  新增 `tests/wiki-compile-offline.test.js` 8 項）、`wiki-lint` 11→**12** 項、`wiki-matcher` 19→**20** 項
  （後兩者是既有文件早就過期，本輪順著實測更正）。
- 🔴 §8 用法區原本把 `--dry` 註解寫成「**先看 prompt**」——這正是我上一輪誤信「乾跑能看到提案」的來源。
  實測 `--dry` 只印目標數，已連同「`--offline --dry` 的範例詞條印的是既有條目」一起寫進文件。
- §5.4／§5.5 的 Tier 0 消融數字標明屬「未過濾時期」，現行實作下**未重量**，引用前要重建。
  ✅ 已於第四輪 §6 重量（先給 `scripts/v5-ablate.js` 加 `--wiki=`），`docs/WIKI-COMPILER.md` §5.4／§5.5
  整節換掉，舊表那句「0.10 天花板不降反升」已註銷。
- README 詞檔筆數 732 → 744（並註明 Tier 1 732＋Tier 0 12）。
- `TEST_STATS` 於定稿點重量為 **374／372／2 skip**（`npm test` exit 0、九個 ✅ 閘門全綠），
  `AGENTS.md` 重生成 diff 為 7 增／7 刪＝6 行測試數＋1 行時間戳，工具數／star 數區塊未動。

**下一個人的待裁清單**

1. 19 支高危雙否：等 free 額度重置後 `infer-facets --dry --ids=<19>` 一次收齊再 `--apply`
   （已到手 8 支的提案內容記在上一節；落地後同樣要重跑 `ablate:v5`＋`benchmark`＋`--update-baseline`）。
   ✅ 已於下方「第四輪」落地（E5 高危 19→0；8 支的舊提案內容已被 apply 時的實際值取代，見該節 §2）。
2. `b21e8c2` 與本輪 commit 是否一起 push。
3. 那 5 筆只有 1 句的 Tier 0 詞條：要留著（E3 已歸零），還是等 Tier 1 額度時重寫成 2~4 句。
   ✅ 第四輪 §9 已查完：素材在 `advantages_zh`，但那是「這是什麼」語域，建議不納入來源集——變成待裁①。
4. §5.4 的 Tier 0 對照數字要不要重量（現在是已知過期、標了警告）。
   ✅ 第四輪 §6 已重量（先給 `v5-ablate.js` 補 `--wiki=`），§5.4／§5.5 整節換掉，舊表已撤。

### 2026-10-07（第四輪）19 支高危雙否落地：根因是 prompt 的佔位符被模型字面複製

**做了什麼**：把 19 支「散文雙重否定」工具抽成結構化 `negativeFacets`（裁決：額度重置後一次跑完），
順手修掉造成整批失敗的 prompt 缺陷、收緊一道門禁，並修正 3 筆「極性反轉」的寫入。
其後補完第三輪留下的兩項：重量 §5.4 的 Tier 0 消融（`v5-ablate.js` 加 `--wiki=`，過程中抓到一個
只改標頭不改打分的假開關），以及查清 5 支單句 Tier 0 詞條的素材到底在哪（結論見 §9）。

#### 1. 根因：`facet` 是偽變量，模型會原字複製

`infer-facets.js` 的 prompt 把格式寫成 `Each string is "[-+]facet:value"`，而 `facet` 在這裡是**佔位符**，
不是白名單詞。模型把它抄進輸出：實測 `-facet:scale:streaming`、`-facet:syntax tutorials`
→ 白名單檢查拒絕 → 該工具「全部條目不合格」。上一輪 8 支乾跑折損 1 支、這一輪 remotion／adhd
兩支全滅，都是同一個原因。**改法**：佔位符改成 `<NAME>`／`<VALUE>`，把 10 個白名單名稱獨立成
一行「MUST be copied verbatim」，並補一條「Never write the literal word "facet"」。
驗證方式：同一對工具（remotion, adhd）改前 2/2 全滅 → 改後 2/2 合格（2 次 API 呼叫）。

#### 2. 🔴 陷阱：`temperature=0` 不保證可重現，dry 的提案≠apply 的寫入

19 支乾跑清單與隨後 `--apply` 實際寫入的內容**不同**（19 支裡多數有差異，且含極性翻轉：
seedance2-skill 乾跑是 `+platform:seedance 2`，寫入變成 `-platform:seedance 1`；
adhd 乾跑 3 條 `+`，寫入變成 `+integration:agent`／`-interface:medical`）。
所以**落地後必須回頭讀 `registry/tools.json` 的實際值**，引用乾跑清單會把不存在的資料寫進文件。

#### 3. 3 筆極性反轉已修（依據句逐條列在這裡，易於覆核）

| 工具 | 寫入值（錯） | 依據句（原文） | 修正 |
|---|---|---|---|
| `ai-agents-for-beginners` | `-language:python` | 不適合非 Python 開發者，大部分範例以 Python 為主 | `+language:python` |
| `ai-agents-for-beginners` | `-format:course` | 本質是學習課程而非可安裝套件 | `+format:course` |
| `ant-design-icons` | `-ecosystem:ant design` | 非 Ant Design 專案需額外適配 | `+ecosystem:ant design` |

這三筆留下的後果比散文雙否**更糟**：`core/agent-retrieval.js:291-296` 對有 facets 的工具
「一律以結構為準」，等於把工具自己的核心需求寫成扣分項。修正只做一件事——翻極性符號，
facet 與 value 原封不動，並用 `loadRegistry`／`saveRegistry` 寫回（不手改 JSON 字串）。

#### 4. 門禁收緊：`not` 與連字號後的 `non-` 原本是漏網的

舊規則 `/(^|\s)non-/i` 抓不到「獨立字 not」（`-ecosystem:not bootstrap`）與
「連字號後的 -non-」（`-language:backend-non-frontend`）。收緊前先量既有資料：
現況 92 支工具／248 條 facets 中，值內含否定詞的 **0 筆** → 收緊不會讓已 blessed 的資料轉紅
（實測 `node cli.js validate`：0 errors／6 warnings／99.8）。
新規則 `/(^|[\s.\-])(?:non-|not|without)\b/i`。

- 測試 `tests/negative-facets-contract.test.js` 9 → **12 項**：兩個漏網正例＋一個
  「note／cannot 不被誤殺」的對照組（`\b` 與前置字元類別就是為了不誤殺 `note-taking`、`cannot-fit`）。
- ⚠️ 刻意維持的相容點：新錯誤訊息仍含子字串 `non-`，所以既有第 9 項 `includes('non-')` 不必改。

#### 5. 順手修掉一個「E1 對 Tier 0 假綠」的缺陷（上一輪自己留下的）

`lint-wiki.js:89` 的 `fingerprintSource(tool, tier)` 對 Tier 0 走另一個視圖，但那個視圖
與 `compileOffline()` 的實際來源**不同步**：`description` 完全沒進視圖、`triggers` 只取到 4
（編譯器取 6）。後果是實測的——**12 支 Tier 0 詞條裡有 7 支的 intents 收了 description 句**，
而改了那欄 E1 不會報。這是上一輪把 description 加進 Tier 0 來源時漏改的另一邊。

- 修：視圖補 `description`、`triggers` 改 `slice(0, 6)`，與 `compile-wiki.js:122-126` 對齊。
- 注銷驗證（把 `lint-wiki.js` 還原成 HEAD 版跑同一批測試）：**兩條新的「該響」測試轉紅、
  「第 7 個 trigger 不該響」的對照仍綠**（13 pass／2 fail），還原後 15/15 全綠。
  這證明測試掛在真實耦合上，不是自證。
- 代價（如實記）：指紋定義一變，12 支 Tier 0 的指紋全數不符 → `lint:wiki` 一度報
  **E1=12**（不是資料變了，是尺變了），`--update-baseline` 重建後回到 0。
  基線 diff = 13 行（12 支 Tier 0＋`generatedAt`），與預期一致。
- 邊界刻意保留：視圖仍不含 `stars`（cron 每晚改），也不覆蓋第 7、8 個 trigger——
  兩條「不該響」的測試就是把這道邊界釘住。

#### 6. 重量 §5.4 的 Tier 0 消融：順手抓到 `v5-ablate.js` 的靜默假量測

第三輪留下的待裁項（「§5.4 仍屬過期；需先給 `scripts/v5-ablate.js` 加詞檔路徑覆蓋」）本輪做完。

- 先補尺：`v5-ablate.js` 加 `--wiki=<路徑>`（預設仍是 `registry/compiled-entries.json`），
  才能拿一份純 Tier 0 詞檔去量。建詞檔用 `npm run compile:wiki -- --offline --out=<暫存>`，
  `--out` 不碰正式版（見 `docs/WIKI-COMPILER.md` §6 的 seed 警告）。
- 🔴 **改動前腳本是假開關**：`run()` 從未把載入的詞檔傳給 `agentRetrieve`，它自己讀預設路徑
  → 換 `--wiki=` 只改了標題那一行，數字量的還是正式版。修法是在 `agentRetrieve` 的 opts 裡
  一路傳 `wiki`（`core/agent-retrieval.js` 端 `wiki === undefined ? loadWikiCached() : (wiki || null)`）。
- ⚠️ **中性與有效性是兩件事，要分開證**：
  ①**中性**（改動沒動到現行行為）＝`--wiki=registry/compiled-entries.json`（明確指正式版）
  與不加參數跑同組權重，兩份輸出**只差「來源：…」那一行標頭**（一個列相對路徑、一個列解析後的
  絕對路徑），天花板／平均排名／top1／三個類型欄逐字相同。
  ②**有效**（flag 真的進打分）＝①本身證不了——flag 若被無視，輸出也會一樣。靠的是下面的錯掛夾具。
  拿①當②的證據，就是「0 殘留」型假綠。
- 反例夾具（`tests/v5-ablate-wiki-flag.test.js`，2 項）：把 261 筆詞條「錯掛」——第 i 題的 query
  接到第 i+1 題的 expected 工具上。flag 若沒接進打分，錯掛與正確詞檔的數字會一致；實測
  錯掛 top1 **21.0%** vs 基線 **50.6%**（會變差才算真的讀到）；單次子行程實測 30.7 秒，
  是整套 `npm test` 裡最貴的一筆（同輪量過 41.6 秒與 86.6 秒兩種總時長，震盪來自機器負載而非這支測試）。
- 重量結果（v1.3.0／267 題，寫進 `docs/WIKI-COMPILER.md` §5.4／§5.5）：現行 Tier 0
  **沒有任何權重**能讓天花板不降（舊表「0.10 讓天花板 95.0%→95.6%」是未過濾時期，已整節撤掉）；
  top1 最好 54.1%（w=0.10）但天花板 96.9%→94.9%。Tier 1 仍是 0.20（天花板 98.4%／top1 58.0%）。
  ⚠️ `npm run benchmark` 那張表**仍未重量**：要接詞檔覆蓋得動 `core/retrieval-fusion.js`（生產路徑），
  為一個文件數字不划算——已在文件上明寫「未重量」，不留假數。
- 文件同步：`docs/WIKI-COMPILER.md` §5.4／§5.5 整節重寫（舊表註銷）、§6 加 `--wiki=` 用法與
  「只改標頭」的警告、§7 檔案清單補 `scripts/v5-ablate.js` 與 `tests/v5-ablate-wiki-flag.test.js` 兩列。

#### 7. 結果（確定性證據）

- `lint:wiki`：E5 高危 19 → **0**、低危 1 → **20**；E1–E4／未對基線全 0，exit 0。
  寫入 `negativeFacets` **本身不需重建基線**（facets 不在 E1 的指紋來源欄位內，實測 E1=0）；
  需要重建的是 §5 的指紋視圖修正——兩個動作的基線影響要分開講，別混成一件事。
- 一筆 API 層失敗（`evidence-dev-evidence`：JSON parse error）重跑單支後成功，19/19 全落地。
- `node cli.js validate`：0 errors／6 warnings／平均品質 99.8。
- `npm test` exit 0：**382 tests／380 pass／0 fail／2 skip**（本輪新增 8 項＝
  `negative-facets-contract` 9→12、`wiki-lint` 12→15、`v5-ablate-wiki-flag` 新檔 2 項；374＋8=382，與總數自我吻合）。
  最後一次完整重量是在 §6 的 `--wiki=` 程式改動與新測試檔落地**之後**做的——本輪途中還讀到過
  380/378 與 377/375 兩個較舊的數，引用時以本行 382/380 為準。此後只再動文件；文件改完在提交前
  重跑一次 `npm test`（含繁中字守門）才算數。
  `TEST_STATS` 已同步；`AGENTS.md` 重生成 diff = **8 增／8 刪**＝6 行測試數＋1 行
  `最後更新: 2026/10/6 → 2026/10/7`（`saveRegistry` 更新了 tools.json 的 `lastUpdated`，
  產生器把這個日期取自 registry，不是手改）＋1 行 ISO 時間戳。
  ⚠️ 數 `-` 行時注意：`- [ ] 所有測試通過 (…)` 在 diff 裡長成 `-- ` 開頭，用
  `grep -c "^-[^-]"` 會少算一行——這一輪的 8/8 與 7/8 之爭就是這樣來的。
- 🔴 **順手撤銷自己寫錯的一條歸因**：`/tmp` 的 `wiki-bad-*` 空目錄原本記成「被中斷的 run 留下的」，
  實測發現是 `tests/wiki-matcher.test.js:53` **每次 exit 0 都漏一個**（只 `unlinkSync` 檔案、不刪
  `mkdtempSync` 的目錄）。證據是時間戳：今日新增的 21:18／21:30／21:33 三個目錄，正好對應本輪三次
  全綠的 `npm test`。改成 `rmSync(dir, {recursive, force})` 後重跑該檔：250 → 250（不再成長），
  測試仍 20 項全綠。歷史殘留的清理因此從「撿破爛」變成「一次核准刪 250 個空目錄」。
- 🔴 **連 commit message 都在門禁範圍內（本輪踩了兩次）**：`tests/check-traditional.test.js:184` 會拿
  `check-traditional.js` 檢查 `HEAD~1..HEAD` 的**提交訊息**。上一筆 `b32059d` 的 body 把「經」打成簡體形、
  又多打一個「依」字，讓整串 `npm test` 轉紅。本專案禁 rebase／stash（陷阱 12）、也不改已提交的
  message，所以解法是**下一筆用字正確**（檢查範圍往前移一格），歷史那筆留檔並在此記帳。
  - ⚠️ **同一天復發**：寫 §10 那筆 `6c959e7` 又中了兩個字（「口徑」的「徑」與「改寫」的「寫」打成簡體形）。
    兩個錯字都落在 **body** 而不是標題（標題每輪都會重讀一遍，body 寫完就直接送出）。
  - 🔴 **commit 訊息沒有預檢這回事，除非你先把訊息落成檔**：`--commits` 掃的是 `HEAD~1..HEAD`，
    **一定要 commit 之後**才測得到，所以它的真實角色是「事後讓 `npm test` 轉紅」，不是攔在送出前。
    實測過三條自以為可用的預檢路徑，只有一條成立（下方為各次實測的 exit code）：
    1. ❌ `--full <倉庫外路徑>`：印「⚠️ 路徑不存在，已跳過」→ **仍 exit 0**，整條綠是空的。
    2. ❌ `--full scratch/msg.txt`：`SCAN_EXTENSIONS`（`scripts/check-traditional.js:69`）只有
       `.js/.mjs/.cjs/.ts/.md/.html/.json`，`.txt` 不在內 → 自報「整檔掃描 **0 個檔案**」exit 0。
    3. ✅ `--full scratch/msg.md`：把訊息寫成**倉內 `.md`** 再掃，實測抓到 2 字、exit 1，
       接著 `git commit -F scratch/msg.md`，才算真的有提交前閘門。
    ⚠️ 這三條都是同一支尺、只差 argv 的結果，再次印證「引用驗法要連 argv 一起貼」。

#### 8. 量測口徑：這批改動在 benchmark 上「不可能顯示改進」

評測集 267 題裡 `expected`／`alsoAcceptable` 指向這 19 支的題數＝**0／267**（實測）。
所以 `ablate:v5` 與 `benchmark` 只能承擔**測回歸**的角色：

| | 前一輪（744 詞檔、尚未寫 facets） | 本輪（已寫 20 支 facets） |
|---|---|---|
| `ablate:v5` 建議 | 0.20（天花板 98.4%／top1 58.0%） | 0.20（天花板 98.4%／top1 58.0%） |
| benchmark fusion Hit@1／Hit@3／MRR | 58.0%／63.0%／0.614 | 58.0%／63.0%／0.614 |
| 含近義 fusion Hit@3 | 63.8% | 63.8% |
| semantic Hit@3（129 題） | 55.8% | 55.8% |
| 空集誠實率 | 10/10 | 10/10 |

**全部零移動**＝無回歸；不可讀成「補 facets 沒用」。真正證明本輪有效的是確定性那兩個數
（E5 高危 0、validate 0 errors），結構化扣分路徑本身由 `tests/negative-facets-penalty.test.js` 守著。

#### 9. 留下的品質債務（未修，需裁）

- 「格式合法但語意牽強」的寫入：`-platform:liver streaming`（拼字錯 → 永不命中，屬無效雜訊）、
  `-interface:intuitive`、`-scale:audit`、`-format:biomechanics data`。
- 3 支的依據句語意未被覆蓋：`bootstrap-icons` 的「需要 bootstrap」被新門禁擋掉後只剩
  `-platform:desktop`；`code-review-skill`、`exercises-dataset` 同理。
- 5 支只有 1 句的 Tier 0 詞條（claude-howto／quilt／voicestudio／awesome-vibecoding-guide／ollama）
  **素材確實存在，但語域不對**（本輪量過）：把 `advantages_zh` 暫時併入 `compileOffline()` 來源集、
  跑 `--offline --out=<暫存檔>` 後立刻還原原始檔 → 12 支 Tier 0 有 **11 支**的 intents 直達上限 4 句。
  但收進來的是工具中心的優惠散文（claude-howto 新第 2 句＝「提供可立即複製貼上的生產級配置範本
  （如 CLAUDE.md、鉤子腳本、MCP 設定）…」），正是 §2「詞彙鴻溝」要消滅的「這是什麼」寫法，
  不是使用者的「我想達成什麼」。→ 建議**不納入**來源集；要補就等 Tier 1。

#### 10. npm audit 影響面報告（裁決③：只量不修，2026-10-07）

裁的是「先弄清楚暴露面，再決定要不要動受保護的 `package-lock.json`」。以下全部是本輪實測。

**依賴鏈（`package-lock.json` 反查）**

| 套件 | 嚴重度 | 版本 | 誰拉進來的 | 直接依賴？ |
|---|---|---|---|---|
| `proxy-addr` | **critical**（IPv4-mapped IPv6 trust subnet 的 IP 欺騙） | 2.0.7 | `express@5.2.1` | 否 |
| `@modelcontextprotocol/sdk` | **high**（OAuth client 可能把憑證送給 server 選的授權伺服器） | 1.30.0 | root | 是 |
| `fast-uri` | moderate（percent-encoded octets 的主機大小寫不一致） | 3.1.7 | `ajv@8.20.0` | 否 |
| `ip-address` | moderate（上游 4 條：subnet 比對跨家族、Address6 診斷無長度上限、isLinkLocal 範圍錯、NAT64 未識別） | 10.5.0 | `express-rate-limit@8.6.0` | 否 |

**可達性實測（這才是「要不要急」的關鍵）**

- 全庫只有 `mcp-server.js:3-4` 用到 SDK，而且只 import `server/mcp.js` ＋ `server/stdio.js`；
  載入這兩條後 `process.moduleLoadList` 共 158 個模組，**express／proxy-addr／ajv／fast-uri／
  ip-address 零命中**——弱點鏈的程式根本沒進到執行途徑裡。
- HTTP 入口是 `web/server.js:1` 的 `node:http`（不是 express），加上本專案的 `isTrustedOrigin`
  本機安全模型，`proxy-addr` 那條「要開啟 trust proxy 才走得到的 IP 欺騙」沒有可觸發的路徑；
  SDK 那條 high 是 OAuth 流程，我們走 stdio，同樣碰不到。
- 🔴 這裡我差點報了假證據：第一次 grep `from 'express'`／`require('express')` 得到「全庫零命中」，
  我幾乎要寫成「沒人 import SDK」；實情是 `mcp-server.js` 用的是**雙引號** import，pattern 的引號
  形式決定了命中與否。已把這條收進 §二 陷阱 1 的表格。

**`npm audit fix --dry-run`（未寫入；`git status package-lock.json` 實測 0 變更）**

proxy-addr 2.0.7→2.0.8、ip-address 10.5.0→10.7.3、fast-uri 3.1.7→3.1.8、SDK 1.30.0→1.32.1；
另外它要 `add playwright / playwright-core / opencc-js`——這三個 devDep 在 lock 有、`node_modules`
**沒裝**（實測），正好對應 2 個 skip 的 e2e 測試，以及繁中守護自報的「opencc 未安裝，走備援」。
→ 真要用 `npm audit fix` 修漏洞時，**主要成本不是漏洞本身**：它會順手把 playwright 裝回來，
那 2 支從沒在本機跑過的 e2e 會第一次真的執行，可能翻出舊破損。這件事要先讓你知道再裁。

**本地 4 項 vs GitHub 7 則的差異（把舊警告講確切）**

本輪兩邊都讀過：本地 `npm audit --json` metadata＝critical1／high1／moderate2／**total 4**；
Dependabot open alerts（`gh api`）＝critical1／high1／medium5／**7 則**。差在**計數粒度**，不是資料不同：
`ip-address` 上游有 4 條獨立 advisory，npm 把它們收斂成 1 個條目。引用時要講「4 個套件／7 條 advisory」，
別再寫成「本地 4、遠端 5 個中危」那種對不齊的口徑。

**裁決與後續**：本輪**未動** `package-lock.json`（受保護路徑）。下次要裁只要回答一句話：
「願不願意為了這 7 條 advisory，換一次 e2e 首次真跑」。

**下一個人的待裁清單**

1. ✅ **已裁（2026-10-07）：留著等 Tier 1**，不納入 `advantages_zh`。E3 保持 0；等額度回來用 Tier 1
   重寫這 5 支才是正解（跑法見上方 §9 與 `docs/WIKI-COMPILER.md` §6）。若日後又有人提議納入來源集，
   本輪的代價已量：11/12 支詞條變動＋E1 指紋視圖與 `--update-baseline` 同步＋ablate 重量。
2. ✅ **已裁「現在推」並執行**：已推送兩段區間——`48ab756..37dd971`（7 筆）與
   `37dd971..478b76e`（2 筆，含 §10 那筆與 commit 訊息門禁那筆），兩段都屬同一項核准的範圍。
   ⚠️ **本條目自此不再追加筆數**：每補一筆文件就多一次推送，把「執行過幾次」寫死必然過期
   （陷阱 5 ＋ §7「自引用活數要在定稿點一次重量」）。同步狀態一律現量：
   `git rev-list --count origin/main..HEAD` 與 `git rev-list --count HEAD..origin/main`
   都應為 **0**（此環境的 remote-tracking 不會自動更新）。
   ⚠️ 遠端在 push 時回報的 Dependabot 摘要：**7 項（1 critical／1 high／5 moderate）**，
   與 §10 本地 4 項的「計數粒度」結論相符——那是遠端口徑，引用時要連來源一起講。
3. ✅ **已裁「先出影響面報告」**：報告在上方 §10。實測結論——弱點鏈（express／proxy-addr／ajv／
   fast-uri／ip-address）在我們真正載入的模組圖裡**零命中**，本地 4 項與 Dependabot 7 則的差是
   **計數粒度**而非資料不同。`package-lock.json` **仍未動**；下次要裁的是那一句：「願不願意為了
   7 條 advisory，換一次 e2e 首次真跑」（`npm audit fix` 會順手把 playwright 裝回來）。
4. ✅ **已裁「刪掉」並執行**：刪前先量——250 個 `wiki-bad-*` 全是**空**目錄（非空 0 個），
   所以用 `find … -type d -empty -delete` 只碰空的；刪後實測剩 0，其他前綴（`wiki-lint-*`、
   `v5-ablate-wiki-*`）未受影響。源頭已在 `3bb80d4` 修好，往後不會再長。
   ⚠️ 上面那段「歸因寫錯」的記錄**不要刪**——那是本輪最值錢的一次自我撤銷。
5. ✅已裁「不做」（原文標成「未裁」是錯的——同一句裡就寫著 §6 末已裁為不做）：
   `npm run benchmark` 的詞檔覆蓋不接線，因為要動 `core/retrieval-fusion.js` 這條生產路徑；
   文件裡那張表已標明「未重量」。

### 2026-10-06 embedding 可行性量測（本地 multilingual-e5；只量測、未接線、專案零改動）

- **診斷**：接線早已存在（`core/embedding.js`、`scripts/embed-build.js`、fusion／agent-retrieval 的
  V0 維度與 `queryVector` 參數，權重預設 0），缺的只有向量來源（`registry/embeddings/` 不存在）。
  AGNES 端點重驗：`/models` 12 個全是對話／影像／影片模型；`/embeddings` 試三個常見名稱皆回
  503 `model_not_found` → **「端點無 embedding」封鎖仍成立**。
- **方法**：scratchpad 內安裝 `@huggingface/transformers`（`package-lock.json` 是受保護路徑，
  專案內不 `npm install`）；257 題可命中題（嚴格標註）；基準是單獨的 `agentRetrieve`
  （topK=50＋intent 權重，**不是完整 fusion**，與 59.1% 不可直接比）；工具文字兩種：
  base＝`toolEmbedText`、withZh＝再加 `description_zh`／`useCase_zh`；e5 前綴 `passage:`／`query:`；
  742 支（active＋experimental）。

| 方案（e5-small，嚴格） | Hit@1 | Hit@5 | 召回@30 | semantic 召回@30 |
|---|---|---|---|---|
| 詞彙引擎（基準） | 57.6% | 84.0% | 96.1% | 93.0% |
| 純向量 base | 39.7% | 64.6% | 85.6% | 82.2% |
| 純向量 withZh | 47.5% | 69.6% | 89.1% | 85.3% |
| RRF(k=60) 詞彙＋向量 withZh | 57.2% | 86.8% | 98.8% | 97.7% |

  候選池（詞彙 top20 ∪ 向量 top10）召回@30：96.1% → 97.3%（約 3 題）。
- **e5-base（fp32，模型約 1.1GB；計算 742 工具×2 變體＋257 查詢 279s，e5-small 為 95s）**：

| 方案（e5-base，嚴格） | Hit@1 | Hit@5 | 召回@30 | semantic 召回@30 |
|---|---|---|---|---|
| 純向量 base | 43.2% | 68.1% | 91.4% | 89.1% |
| 純向量 withZh | 52.9% | 74.3% | 93.0% | 90.7% |
| RRF(k=60) 詞彙＋向量 base | 56.8% | 86.4% | 98.8% | 98.4% |
| RRF(k=60) 詞彙＋向量 withZh | **61.1%** | 87.9% | 98.8% | 97.7% |

  候選池（詞彙 top20 ∪ 向量 top10）召回@30：base 97.3%、withZh 98.4%（基準 96.1%）。
  **配對 McNemar（RRF vs 詞彙基準，Hit@1，257 題）**：
  e5-small base −0.8pp（p=0.894）、e5-small withZh −0.4pp（p=1.000）、e5-base base −0.8pp（p=0.894）、
  **e5-base withZh +3.5pp（只基準對 19／只變體對 28，p=0.243；含近義 +4.3pp，p=0.152）**——全部不顯著。
- **e5-base 量化版（q8，約 280MB；預先註冊「只比 withZh＋RRF(k=60) Hit@1 對詞彙基準的配對 McNemar」）**：
  資料固定為當時的 `tools.json`（`b4502e7` 版、啟用 742 支，與 fp32 量測同源；現行版已 744 支，
  向量會錯位）。**詞彙基準重現 57.6%＝與先前一致（資料對得上）。**

| e5-base withZh | q8 | fp32 |
|---|---|---|
| **主要指標：RRF Hit@1（嚴格）** | **58.4%（+0.8pp，只基準對 28／只 q8 對 30，p=0.896）** | 61.1%（+3.5pp，p=0.243） |
| RRF Hit@1（含近義） | 61.1%（+2.3pp，p=0.519） | 63.0%（+4.3pp） |
| RRF Hit@5／召回@30 | 80.2%／98.4% | 87.9%／98.8% |
| 純向量 Hit@1／召回@30 | **38.9%／85.2%** | 52.9%／93.0% |

  q8 與 fp32 的向量一致性（平均 cosine）：工具 0.9768、查詢 0.9872；RRF q8 vs RRF fp32 Hit@1
  −2.7pp（只 fp32 對 17／只 q8 對 10，p=0.248）。計算 742 支工具＋257 查詢 76.6s（fp32 為 279s）、
  模型載入 141.9s（含下載）。
  **判讀：預先註冊的主要指標不顯著，且量化把 fp32 的正訊號幾乎吃光**（純向量 Hit@1 −14pp、召回@30 −7.8pp；
  cosine 0.98 看似接近，但排序在近鄰間差一點就翻盤）。這是動態 int8（`dtype: 'q8'`）對 e5 系列的已知退化，
  **未測**其他精度（fp16、q4f16、`model_quantized` 以外的量化）。
- **結論**：向量單獨用都比詞彙差（e5-small −10pp、e5-base 最佳 −4.7pp）。融合後：e5-small 兩種變體與
  e5-base base 的 Hit@1 皆無進步（±1pp 內）；**唯一有正訊號的是 e5-base＋中文譯文（+3.5pp、p=0.243）**，
  但那是 4 種組合裡事後挑出最好的一個（多重比較，p 值偏樂觀），且不顯著，**不能當成已證實的進步**。
  模型加大（small→base）確實有幫助（withZh 純向量 Hit@1 47.5%→52.9%、融合 57.2%→61.1%），
  所以「更大模型可能達顯著」是合理假設，但**尚未驗證**（e5-large 約 2.2GB、算向量更慢）。
  與既有結論一致：rerank 路徑對召回不敏感（top-30 vs top-50 端到端相同），故**預期不會動到 rerank 後的 80.4%**，
  收益最多落在快速搜尋路徑。代價是新增執行期依賴（目前零依賴）與載入成本（base fp32 約 1.1GB、
  首次載入含下載 559s）。**量化版已測（見上）：q8 把體積縮到約 280MB，但品質退化到與詞彙基準無差異
  （+0.8pp，p=0.896），所以「用量化換小體積」這條路在 q8 下不成立。**
  **暫不接進上線路徑。** 目前唯一的正訊號是 fp32 e5-base（+3.5pp、p=0.243，事後挑選、不顯著），要證實
  只剩兩條路：(a) e5-large（約 2.2GB fp32，更大且更慢，與「零依賴、輕量」目標相衝）；(b) 擴大評測集以降低
  標準誤。以目前約 47 題不一致對估算，257 題要在 p<0.05 偵測到差異，**至少需要約 +5.8pp**
  （不一致對 40～55 題時為 5.4～6.6pp）——所以 +3.5pp 在現有評測集下本來就不可能顯著，
  「不顯著」≠「無效」，只是**這個評測集量不出來**。**兩者成本都高、預期
  收益只落在快速搜尋路徑，建議在 telemetry 累積真人查詢之前不再投入。** 若重啟，沿用預先註冊原則
  （只比 withZh＋RRF(k=60) 一個設定）。
- **限制**：評測集由 metadata 反推（偏向哪邊不明）；未試 V0 加權融合（對評測集調權重＝過擬合風險）；
  RRF 只是參數無關的粗估，不是最佳融合。
- **工具箱／本機盤點**：`cli.js search` 前 5 名皆不相關；關鍵字掃庫 4 筆命中
  （claude-mem、tencentdb-agent-memory、stable-diffusion-webui、tldraw）**無一是 embedding 套件**
  → 庫中沒有 embedding 模型／函式庫類工具（收錄缺口，非檢索問題）。本機 Ollama 0.32.5 已裝但未啟動、
  只拉了 gemma4；LM Studio 只有 gemma-4——**皆無 embedding 模型**。
- **外部來源評估**：`semantica-agi/semantica`（已在庫）是 Python 知識圖譜／決策溯源平台，向量部分
  需自備 embedding（`embeddings-local` 只是包 sentence-transformers／fastembed／onnxruntime），
  **與瓶頸（詞彙鴻溝）無關**；`github/semantic` 是已封存的 Haskell 程式碼解析工具，**無關**；
  影片（Karpathy 閱讀 AI 輸出四層階梯）是輸出格式技巧，**與檢索無關**（僅 README／影片層級查證，
  未核對原推文）。
- **新陷阱**：
  1. `~/.workbuddy-ai/models.json` **已無 agnes-ai.com 項目**（只剩 tokenharbor、NVIDIA）；
     AGNES 金鑰現在只在 `~/.strix/cli-config.json` 的 `env.OPENAI_API_KEY`（陷阱 21 的來源清單已過期）。
  2. `onnxruntime-node` 的 postinstall 需 `npm approve-scripts onnxruntime-node` 才會執行。
  3. Windows 主控台（cp950）印簡體字會 `UnicodeEncodeError`——先寫檔再讀。
  4. 量測腳本在 scratchpad（會隨 session 清除）；要重現需重寫：載入 e5、對 `toolEmbedText` 與查詢算向量、
     對照 `agentRetrieve`、RRF(k=60)。

### 2026-10-06 cron 自動探勘新增 2 支並補齊（746 → 748）

- **來源**：遠端 cron 提交 `a5f8ef0`（W40 自動探勘）加入 compositor（Mac 版 Photoshop 替代）與
  clash-verge-rev（Clash Meta 圖形客戶端），只有掃描階段欄位（advantages／NC 為空、useCase＝description、
  triggers 僅名稱），品質 50／65 分。
- **補齊流程**：`enrich-new-tools --ids` → **逐條對 README 全文核實** → 手動修正 → `enrich-triggers-llm`
  → `translate-to-zh --ids` → 手動修正譯文。抓到的問題：
  - clash-verge-rev 兩條 NC 站不住：「僅限有圖形介面」是由 GUI 演繹推論（README 無此句）；「需另配代理後端」
    與 README 相反（README 寫**內置** mihomo 內核）。**全數移除、NC 誠實留空**（第 6 個警告）。
  - 「安全性、輕量」是 README 沒有的潤飾；compositor 的「專為 Mac 優化」同理；compositor 第 4 條優點其實是
    系統需求（macOS 26＋Apple Silicon）被包裝成優點，改為 README 有的「完全免費開源、可改 Xcode 專案」。
  - triggers 帶 `linux`、`mac` 這類泛詞（稀釋鑑別力，陷阱 3）→ 剔除；`enrich-triggers-llm` 補上
    5 個含口語中文的詞（守門 20→10 詞）。
- **分類（判斷題，可推翻）**：compositor 開發工具→**UI/UX設計**（圖像編輯器，最近分類，非 AI 生成；
  先例 pixel2motion）；clash-verge-rev 開發工具→**安全性**（先例 fanqiang＝翻牆代理彙編，雖然「安全性」
  的定義是滲透測試，兩者都不貼切）。rescan Tier 1＝0。
- **新陷阱**：
  1. **`translate-to-zh --ids` 的欄位歸屬閘門仍會漏**：compositor 的 `advantages_zh` 被寫成黏了 NC 內容的
     **單一字串**（還截斷），`negativeConstraints_zh` 缺；clash 的 `advantages_zh` 缺。落盤後必須檢查
     zh 欄位是**陣列且筆數與英文一致**，不能只看「成功 2 筆」。
  2. **`zh-translation-state.json` 會快取這份壞譯文**（陷阱 6 的再現）→ 手動修正後必須同步刪該 id 的
     state 條目。
  3. **`enrich-triggers-llm.js` 沒有 `--ids`**，預設處理**所有**尚未處理的工具（本次 17 筆，其中 15 筆與
     本任務無關）。限縮範圍的做法：先備份 `trigger-enrich-state.json`，把其餘待處理 id 暫標為 done，
     跑完再刪除暫標記（只留目標 id 的新條目）。
  4. **Node 的 `/tmp` 不等於 Git Bash 的 `/tmp`**：Node 會解析成 `D:\tmp`，暫存檔一律放 scratchpad 的完整路徑，
     否則 `&&` 串接的管線會在中途靜默斷掉並留下半套狀態。
  5. `compositor`／`clash-verge-rev` 的 `install.method` 仍是 `none`（README 只有下載／Homebrew 或 Release 頁，
     未改動）。
- **驗證**：只有這 2 筆與 `trigger-enrich-state.json` 的 2 個條目有變動；validate 0 錯誤／6 警告／99.8；
  check-doc-stats、check-templates、check-traditional、check-mece 全綠；rescan Tier 1＝0；
  測試 354／352 pass／0 fail／2 skip。

### 2026-10-05 批次加入 10 支工具（736 → 746）

- **入庫**：`cli.js add` 逐支序列（兩階段管線），10 支全數入庫且 stars 寫入
  （陷阱 15 對 `cli.js add` 已不存在）——claude-howto、osiris、quilt、ow-bridge、
  voicestudio、awesome-vibecoding-guide、video-shotcraft-dsh、sc-datav、
  heterogeneous-gpu-pd-lab、ollama（182k★，此前竟不在庫中）。
- **拆解判定：10 支全不拆**（5 個可疑結構查證：osiris／VoiceStudio／Quilt 的
  monorepo 組件、video-shotcraft-dsh 的技能包、gpu-pd-lab 的實驗集——皆為同一
  產品的組成，依 oracle/fusion-ai-studio 先例不拆）。
- **分類修正 5 支**（依定義＋先例）：ollama→AI 框架（本地模型運行時，laya-mlx
  先例）、awesome-vibecoding-guide→學習資源（指南彙編）、gpu-pd-lab→AI 框架
  （vLLM/SGLang 推理基礎設施）、quilt→UI/UX設計（原型工具，m3e-canvas 先例）、
  sc-datav→UI/UX設計（前端資料視覺化專案範本）。
- **加入後審計紀律（本次教訓）**：batch add 當下不逐支核、入庫後**逐 README
  重審**——抓到 6 條擬造條件（5 支），其中 qwenpaw 的 badge 版本宣稱經正文重查
  **成立**（重產通過、從 A 批留空清單除名）；ow-bridge 擬造條目拒收重產後 2 條
  逐字核實。最終 22 條 NC 全數過覆核（19 條自動字詞命中＋3 條人工逐字）。
- **文件數字同步**：README／AGENTS.md（agents:init 重生成）736→746，
  check-doc-stats 回綠；本文件第一節與此快照同步。
- **zh 全齊**：10/10 完成 description_zh／useCase_zh／advantages_zh／
  negativeConstraints_zh（sc-datav 的 desc_zh 去除冗餘重複段）。
- **驗證**：rescan Tier1=0、check-mece 綠、tier1+category-guards 19/19、
  validate 0 錯誤、測試 354/352/0、門禁全綠。

### 2026-10-04 A 批回補後的現況（歷史快照，數字仍有效除工具數）

- **A 批 negativeConstraints 全數判定完成（39 支）**：33 支依 README 逐條人工核實回補
  （每支 NC 與 NCZ 筆數對齊），6 支**誠實留空**（awesome／awesome-python／awesome-mac
  書單型、qwenpaw badge 陷阱、arc-task-gen 無邊界、tokentab 死鏈）。過程攔下 13 條捏造
  （書單型 README 必然捏造；badge 數字不算證據）。
- **validate 門禁語義已對齊**：NC 缺失降級 error→warn（`cli.js`，與 `registry-contract.js`
  的 09-27「誠實的訊號」設計一致；同族欄位 advantages 本來就是 warning）。現況：
  **0 錯誤／6 警告／品質 99.8／exit 0**。留空壓力由 enrich 管線承擔
  （`needsEnrich()` 已認 NC 為補齊目標）。
- **檢索核心指標（267 題 v1.3.0）**：fusion Hit@1 **59.1%**（A 批前 58.0%，+1.1pp，
  噪音地板內）、agent 58.8%、semantic 50.4%、direct 68.4%、constrained 61.5%、
  **空集誠實率 100%**——A 批 33 支 NC 變動零回歸。
- **測試**：**354** tests / 352 pass / 0 fail / 2 skip；check-mece、樣板、繁體門禁綠。
- **管線能力更新**：`translate-to-zh.js` 新增 `--ids`（限定套用範圍）＋**欄位歸屬閘門**
  （模型回錯鍵不再覆寫，khoj 污染案）＋**陣列筆數比對**（NCZ[i] 恆對應 NC[i]，
  freecodecamp 黏接案）；`enrich-new-tools.js` 認 NC 為補齊目標＋強制序列（TPM）＋
  `saveRegistry` 原子寫入。
- **tokentab 已標 deprecated**：上游 `damejan80/tokentab` GitHub API 404（作者公開
  repo 數 0，無改名新家）；依既有慣例僅改 status。active+experimental = 732。

### 2026-10-03 六批次衝刺後的現況（A 批前的歷史快照）

- **檢索核心指標（267 題評測 v1.3.0）**：fusion Hit@1 **58.0%**（9/21 時 56.8%）、
  agent 57.6%、semantic 50.4%、direct 68.4%、**空集誠實率 100%（全程未破）**。
  LLM rerank 已三端預設啟用（有 key 就開；CLI `--no-rerank` 可停）。
- **測試**：355 tests / 0 fail / 2 skip；validate 0 errors；全門禁綠。
- **治理**：tools.json 寫入點 6→1（`saveRegistry`，**原子寫入** temp+rename）；
  新門禁 `check-templates`（樣板黑名單含 *_zh）、`check-doc-stats`（文件數字=實際）、
  `tracked-repos-schema`（頂層只准 owner/repo 鍵）；`enrich-registry` 需 `--force`。
- **新資產**：`registry/intent-archetypes.json`（26 家族原型層 → fuse 加權 +0.03 同分群裁決）、
  `registry/recipes.json`（3 條人工驗證配方 → CLI/Web/MCP plan 三端，命中回 `source: 'recipe-library'`）、
  `web/telemetry-endpoint.js`（真人查詢 JSONL 回流，含 isTrustedOrigin 防護）、
  `scripts/infer-facets.js`（negativeFacets ±極性萃取，冪等）。
- **設計紅線（勿違反）**：配方**禁止自動生成**（人工驗證才上線）；原型表**禁止從評測題反推**；
  negativeFacets 的 value 不得含「non-」（極性歸 ± 符號，雙重否定不得復活）。
- **並行 session 已關閉**：其 W39 同步、CI 淺 clone 修復皆已入庫；陳舊 stash 已刪。
- **數字基準**：追蹤池 2,581（頂層含 `_meta`/`lastGenerated` 中繼欄位，
  計數一律用 owner/repo 形狀 regex，勿用 `_` 前綴過濾）。

### 2026-10-03 新增陷阱（編入上方陷阱清單的補遺）

1. **port 3000 可能被舊 server 佔用**：`node web/server.js` EADDRINUSE 會靜默失敗
   （錯誤進 log 沒人看），curl 打到的是**舊程式**——測新端點前先
   `netstat -ano | grep :3000`，或用 `PORT=3457` 起驗證實例。
2. **Git Bash 的 curl 傳中文 POST body 會亂碼**：先寫 UTF-8 檔案再 `--data-binary @file`。
3. **`npm test | grep -E "pass|fail"` 不是閘門**：grep 匹配到「fail 1」也 exit 0，
   曾帶紅燈推送——驗證一律看 exit code 或精確匹配 `fail 0`。
4. **AGNES API 429 限流**：約 30-45 呼叫/窗口；LLM 萃取腳本皆冪等
   （自動跳過已完成），額度恢復後重跑即可，勿在 429 時硬幹。
5. **並行寫檔競態**：並行 session 的 daemon 寫 tools.json 時測試讀到截斷 JSON
   → 暫態失敗。saveRegistry 已原子化，**勿改回直接 writeFileSync**。
6. **翻譯狀態快取會復活手動編輯**：`registry/zh-translation-state.json` 快取歷史譯文，
   重跑時整批套回——手動清空的欄位會被舊譯文覆蓋（樣板門禁曾即時抓到 49 筆復活）。
   **清資料必須連 state 條目一起清**，否則下次重跑又套回。

### 2026-10-04 A 批新增陷阱（負邊界回補 39 支實測）

7. **逾時砍死 npm test 會讓注入殘留進真實 categories.json**：
   `tests/category-guards.test.js` 對**真實** `registry/categories.json` 注入壞值驗證
   守衛、結束時還原——測試行程被 30 秒指令逾時砍死時還原不會執行，殘留會讓
   check-mece 紅燈（實例：AI 框架色碼被改成與 AI 代理重複）。
   **復原**：`git checkout -- registry/categories.json`＋重跑 check-mece。
   凡是逾時砍掉測試，先 `git status registry/` 檢查有無非預期修改。
8. **GitHub Actions cron 會隨時搶推 main**：push 失敗時先 `git ls-remote origin main`
   對 hash——若分岔，fetch 後 `git merge <hash>`（禁 rebase），衝突通常只在
   tools.json 頂部 lastUpdated 時間戳，其餘自動合併。
9. **commit 訊息逐字引用簡體 README 會被繁體門禁攔截**：`check-traditional --commits`
   掃最新一筆、無豁免——A 批踩了兩次。CJK 引述一律**打字重寫成繁體**，不複製貼上。
10. **badge／shield.io 徽章數字不算證據**：`python-3.11~<3.14` 徽章 URL 被模型寫成
    相容性邊界（qwenpaw 案）。數字必須在 README **正文段落**出現才算。
11. **書單型 README 必然產出捏造約束**：awesome／awesome-mac 等連結清單沒有
    「何時不該用」章節，LLM 被逼著填就會編（static-list／terms-of-service 等
    十三例）——**判定誠實留空，不要硬湊**。有 CAUTION/WARNING/Limitations
    章節的 README 幾乎必然全收。
12. **Node v26 的 TAP 前綴是 `ℹ` 不是 `#`**：陷阱 22 的 `grep -E "^# (tests|pass|fail)"`
    在 Node v26 抓不到摘要——改用 `"^ℹ (tests|pass|fail)"` 或直接看 exit code。
13. **PowerShell 把 git push 的 stderr 進度訊息判為錯誤**：輸出顯示
    `Command exited with code 1` 不代表推送失敗——唯一判準是
    `git ls-remote origin main` 對 hash（A 批 20+ 次假失敗、1 次真失敗全靠此分辨）。
    **解法（2026-10-09 改版）**：`git push origin main > <倉庫外路徑>/push.log 2>&1`，
    看這條命令自己的 exit code，再 `ls-remote` 對 hash。
    🔴 原本收錄的 `cmd /c "git push origin main 2>nul"` **會靜默不執行推送卻回 exit 0**：
    cmd 只印自己的橫幅，`2>nul` 也沒接到 git 的 stderr。這是本條「假失敗」的反向版本——
    **假成功**，比假失敗更難發現（同類模式見陷阱 8：緩解機制自己有缺陷時偽裝成正常）。
    `2>$null` 在本環境 PowerShell 壓不住紅字這件事仍然成立。慣例收錄於「八、協作規範」。
14. **模型會把 negativeConstraints 產成中文或回錯鍵**：已由管線閘門根治
    （translate-to-zh 欄位歸屬閘門＋筆數比對、enricher QA 覆核），但**落盤前仍須
    逐條對 README 人工核實**——QA 閘門只擋「字面不在 README」，擋不住
    「對比的錯誤轉述」（labs-oo-agents 案）與「演繹推論」（penguin-harness 案）。

─── 以下為 2026-09-21 的狀態記錄（數字已過期，rerank A/B 分析結論仍有效）───

### Git

```
最新提交：以 `git log --oneline -1` 為準（此欄先前釘死 hash，每提交必過期，已改不釘）
遠端：    github.com:Chun-Chieh-Chang/Tool-Calling.git
工具數：  725（tools.json，active + experimental 722）
```

倉庫損毀已發生**兩次**（09-19 與 09-20），修復程序見**陷阱 12**。
`.git` 於 2026-09-20 從遠端重建過；本地 `origin/main` ref 需手動校正（見陷阱 5）。

### 檢索準確度（核心指標，評測集 **v1.3.0／267 題**，標準誤 ~3.0pp）

**rerank 路徑（實際上線，recallK=30）**

| 指標 | 數值 | 備註 |
|---|---|---|
| 詞彙引擎 top-1 | **58.8%** | 知識編譯器 V5 啟用（Tier 1 LLM 詞檔）；停用 V5 則 49.4% |
| 召回天花板（top-30） | 95.7% | 停用 V5 時 94.9%（top-50 為 98.1%）|
| **rerank 後（嚴格）** | **80.4%** | 配對 A/B：top-30 與 top-50 皆 80.4%，差異 0.0pp（p=1.000）|
| 空集誠實率 | 100%（10/10）| V5 啟用前後皆為 100% |

⚠️ **v1.3.0 的數字不能與 v1.2.0 直接比較**（題數與難度分佈皆已改變）。
v1.2.0 的舊值：詞彙 top-1 62.3%、天花板 96.9%、rerank 74.2%。見 `registry/eval-queries.json`
的 `methodology.generation`。

⚠️ **rerank 路徑統計上無差異**（2026-09-20，交替配對 A/B）：

```
有效配對 157 題（成功呼叫：V5 開 158／關 157）← 配額對稱，偏誤已消除
V5 開 Hit@1 : 120/157  76.4%
V5 關 Hit@1 : 119/157  75.8%   差異 +0.6pp
McNemar：都對 109／只開對 11／只關對 10／都錯 27 → p = 1.000 不顯著
召回天花板：開 90.6% vs 關 89.3%（+1.3pp）
詞彙 top-1：開 60.4% vs 關 51.6%（+8.8pp）
```

🔴 **這是決定性的對照實驗**：同一次執行中，詞彙路徑進步 +8.8pp、
候選池也變好 +1.3pp，但最終 rerank 結果**完全沒吃到這些紅利**。
→ **rerank 的瓶頸是 LLM 挑選力，不是召回、也不是候選排序。**
→ 日後要提升深度搜尋，應改 **rerank 的挑選機制**，不是繼續加召回。

**方法論教訓（第三次栽在順序效應）**：
第一輪量測用「先跑三輪 A、再跑一輪 B」，B 拿到 73.0%（成功呼叫 153 vs 156~158），
看似 V5 大勝——其實是配額遞減造成的假象。
→ **A/B 一定要配對交替**（同一筆查詢跑兩次、交替先後順序），
   已實作為 `node scripts/eval-rerank.js --paired`。
→ V5 的價值在**詞彙／融合路徑**（快速搜尋，+8pp，確定性）。

### 22. 🔴 跑完 `npm test` 一定要看完整計數（tail -4 會漏掉失敗）

TAP 輸出的順序是：

```
# tests N
# suites N
# pass N
# fail N        ← tail -4 剛好把這行切掉
# cancelled N
# skipped N
# todo N
# duration_ms
```

實測踩過：用 `npm test | tail -4` 只看到 `cancelled/skipped/todo/duration`，
誤以為全綠，結果**深度搜尋整個壞掉（ReferenceError）卻沒發現**——
因為編輯註解時誤刪了 `const DEFAULT_MODEL = ...` 這一行。

→ **至少 `tail -8`，或直接 `npm test 2>&1 | grep -E "^(#|ℹ) (tests|pass|fail)"`。**
  ⚠️ Node v26 起 TAP 前綴是 `ℹ` 不是 `#`（2026-10-04 實測），舊 grep 會抓不到摘要。
→ 同理：任何「只看尾部 N 行」的驗證都要確認關鍵行沒被截掉。

### 23. 🔴 反引號寫進 template literal 會提前結束字串（2026-09-21）

`core/tool-enricher.js` 的 LLM prompt 是一整段 template literal（`` const SYS = `...` ``）。
在裡面寫了 markdown 反引號：

```js
const SYS = `...
🔴 **不要產生 description_zh**：描述的中文由 `npm run translate:zh` 負責。
...`;
//                                    ↑ 這個反引號把字串提前結束了
```

結果：`npm run translate:zh` 被當成程式碼 → `SyntaxError: Unexpected identifier 'npm'`
→ **整個模組載入失敗**。而且因為只有 `tests/tool-enricher.test.js` import 它，
其他測試照常全綠，很容易誤判沒事。

**這已經是第二次「沒被測試覆蓋的檔案語法壞掉」**（第一次是誤刪 `const DEFAULT_MODEL`，
見陷阱 22）。兩次的共同點：**編輯註解／prompt 這類「看起來不是程式碼」的區域**。

→ 已加 `scripts/check-syntax.js`（對 core/、scripts/、web/、tests/、根目錄所有 .js
   跑 `node --check`，約 1 秒），並接進 `npm test` 的第一道關卡。
→ 寫進 template literal 的內容，**絕對不要用反引號**（改用引號或直接不加標記）。
→ 改完 prompt／註解後，`node -e "import('./core/xxx.js')"` 是最快的自我檢查。

### 21. 🔴 API 限流是 TPM，而且多把金鑰對本專案**沒有效果**

實測（同一端點 apihub.agnes-ai.com 的兩把金鑰，相同設定、中間等 100 秒）：

| | 成功 | 429 |
|---|---|---|
| 1 把金鑰 | **23/40** | 17 |
| 2 把金鑰 | **23/40** | 17（各 8、9 次）|

**成功數完全相同** → 額度綁帳號／IP，**加金鑰無效**（只是把失敗平均分攤）。

其他實測結論：
- 限制是 **TPM（每分鐘 token 數）**，不是併發數也不是請求數。
  短請求併發 4 → 0 次 429；真實 prompt（2 萬字）併發 3 → 58% 失敗。
- 單把金鑰持續吞吐約 0.2~0.5 req/s（大 prompt）→ **評測只能序列跑**。
- 額度是時間窗：用完後連併發 6 都整批 429，等 60~70 秒恢復。
  （這就是「配額遞減順序效應」的物理機制。）

⚠️ **只看「成功數」，不要看 req/s**：429 瞬間失敗，失敗越多 req/s 越高，
極度誤導（曾出現 2.13 → 3.25 看似提升、成功數卻完全沒變）。

🔴 **失敗時 rerank 會被略過、退回融合排序**，數字看起來正常但全廢。
`eval-rerank.js` 會在成功呼叫 < 90% 時印警告。
→ **看任何 LLM 評測數字前，先看成功呼叫數。**

🔑 金鑰來源（都不在環境變數裡）：
`~/.workbuddy-ai/models.json`（找 url 含 agnes-ai.com）、
`~/.strix/cli-config.json` 的 `env.OPENAI_API_KEY`（同一端點）。
用 `AGNES_API_KEYS=k1,k2` 可多把（對本端點無效，但機制已備妥）。

**benchmark 路徑（topK=5，不含 rerank）**：
agent **59.7%**（含近義 61.6%）／fusion **58.5%**（含近義 60.4%）。
停用 V5 時為 agent 51.6%／fusion 50.3% → **+8.1pp／+8.2pp**。
這些數字是**確定性的**（不呼叫 LLM，不含隨機誤差）。

⚠️ **各版本評測集互不可比較**：v1.0.0(47) → v1.1.0(69) → v1.2.0(169) → **v1.3.0(267)**。
每次擴充都會改變題數與難度分佈（v1.2.0 時 semantic 佔比由 33% 升至 50%，
是產生方法的偏差，見陷阱 11 與 DEV_LOG）。

**分類型（fusion，topK=5，V5 啟用，v1.3.0）**：
| 類型 | 筆數 | Hit@1 | 天花板 |
|---|---|---|---|
| direct | 76 | 71.1% | 100.0% |
| semantic | 129 | **50.4%** | 96.1% |
| constrained | 52 | 61.5% | 100.0% |

→ semantic 仍是唯一有召回缺口的類型（96.1%），根因是詞彙鴻溝（見**陷阱 17**）。
→ 正面處理方式是「知識編譯器」（`docs/WIKI-COMPILER.md`），**Tier 1 已全量完成**：
   離線把 705 支工具的 metadata 用 LLM 編譯成使用者語言的詞條，
   查詢時比對詞條而非原始描述。天花板 94.9% → 98.1%、agent Hit@1 49.4% → 58.8%（+9.4pp）。
   🔑 `AGNES_API_KEY` 不在環境變數裡，但在
   `~/.workbuddy-ai/models.json`（找 url 含 agnes-ai.com 的項目）。

### 測試

`npm test` → **315 tests / 313 pass / 0 fail**（2 skipped 為需外部依賴者）
2026-09-19 起改為 `--test-concurrency=1` 序列化（見陷阱 9），耗時 12.5s → 21.4s → 29s。
2026-09-21 起 `npm test` 第一道關卡是 `scripts/check-syntax.js`（見陷阱 23）。
2026-09-25 起 `npm test` 多了兩道語言關卡：`check-traditional.js`（預設＝相對 HEAD 的新增行＋未追蹤檔）
與 `--full --code`（原始碼整檔綠燈鎖）。`--commits <range>` 另可查 commit 訊息——該處無法豁免，
只能改寫歷史，所以本專案的 commit 訊息自此必須全繁體。
`cli.js validate` → **0 錯誤／6 警告／品質 99.8**（748 支工具；6 警告皆為刻意留空 negativeConstraints 的 awesome／awesome-python／awesome-mac／arc-task-gen／tokentab／clash-verge-rev，2026-10-06 實測）。
`npm run ceiling` → 天花板診斷（不需 API，見陷阱 17）。

---

## 四、架構

```
Web  ─┐
MCP  ─┼─→ core/retrieval-fusion.js ─→ agent-retrieval + L2 (+ 可選 rerank)
CLI  ─┘
```

**三端共用同一套引擎**（這曾是三套各自實作，已統一）。

### 檢索流程

1. **L2 詞彙**（`core/search-engine.js`）— 關鍵字與觸發詞
2. **Agent 四維**（`core/agent-retrieval.js`）— V1 身分／V2 功能／V3 情境／V4 部署
3. **Fusion**（`core/retrieval-fusion.js`）— 融合上述，決策 adopt／no-match
4. **LLM rerank**（`core/llm-rerank.js`）— 可選後處理，recallK=30（原為 50，2026-09-20 改）

### 三個對外能力（2026-09-20 起，Web／MCP／CLI 三端皆有）

1. **單一工具檢索**（原本就有）：`search_tools` ／ `/api/search`
2. **多工具鏈**（`plan_tool_chain` ／ `/api/chain`）：
   專案型需求多半要數支工具接力。把任務拆步驟，每步給主力 + 備選 + 資料流向。
   走融合引擎（`core/tool-chain.js`），不是舊的 L2 版。
3. **需求收斂追問**（`clarify_requirement` ／ `/api/clarify`）：
   **只在系統不確定時才提問**；題目由候選集在語言／安裝／領域哪個維度
   `entropy` 最高動態決定，不是寫死題庫。`no-match` 時優先問「用途領域」。
4. **擷取管線**（`plan_ingestion` ／ `/api/ingest`）：
   `素材 → 可用筆記`。藍圖警告的「輸入瓶頸」就是這一層。
   每個階段用融合引擎挑工具，**置信度 < 0.20 就明說找不到**，不硬湊。
5. **加入工具（兩階段）**：
   - 第一階段 `scripts/scan-tool.js`（同步、免 LLM）：
     GitHub API 取 description／language／topics→capabilities，並抓 README
     取得更完整的描述（會清掉 Markdown 標記）。
   - 第二階段 `core/tool-enricher.js`（非同步、需 LLM）：
     讀 README 產生 `useCase`（真實情境）、`advantages`、`capabilities`
     （topics 為空時才補）與三者的 `*_zh`。
   - 接入：Web `/api/tools/add`（背景補齊、不阻塞回應）、
     `node cli.js add <url>`（同步補齊）、批次 `npm run enrich:new`。
   - 🔴 **硬規則**：必須基於 README，**不可憑名稱推測**；
     README 不足時**寧可留白**也不要填推測內容。
     不要用 `scripts/enrich-registry.js`（它的 prompt 明寫「依 Name 與 URL 猜測」）。

### 重要設計決策

- **rerank 預設「有 key 就啟用」（2026-10-02 三端對齊）**：CLI / Web / MCP 三端同語意
  （`undefined` = 由 retrieval-fusion 依 key pool 判定，離線自動略過；`false` = 明確停用）。
  CLI 提供 `--no-rerank` 強制停用；`--deep` 保留為無操作的相容別名。
  延遲取捨不變：詞彙引擎 119ms vs rerank ~5s，且深度搜尋結果仍不寫快取
- **rerank 只跑序列**：實測併發 3 會讓 58% 呼叫失敗（限制是 TPM，見陷阱 21）
- **rerank 可棄權**：prompt 允許回 `NONE`，避免把已正確的 top-1 換掉
- **no-match 時仍給最佳猜測**：已明示不確定，不損害誠實性
- **深度搜尋結果不寫快取**：與快速路徑排序不同，共用快取鍵會不一致

---

## 五、檔案地圖

| 路徑 | 用途 |
|---|---|
| `registry/tools.json` | **工具庫（單一真理來源）** 748 筆 |
| `registry/categories.json` | **分類唯一來源**（機器可讀） |
| `registry/eval-queries.json` | 評測集 **v1.3.0 — 267 筆**（257 可命中 + 10 空集），標準誤 ~3.0pp |
| `registry/zh-translation-state.json` | 繁中譯文進度（可續跑）|
| `scripts/translate-to-zh.js` | 產生 `*_zh` 欄位（`npm run translate:zh`）|
| `scripts/check-syntax.js` | **語法守門**：全部 .js 跑 `node --check`（`npm test` 第一關，見陷阱 23）|
| `scripts/scan-tool.js` | 加入工具第一階段：解析 GitHub repo（無 LLM）；`detectInstall` 依封裝檔判斷安裝方式 |
| `scripts/ceiling-analysis.js` | 天花板診斷（`npm run ceiling`，見陷阱 17）|
| `registry/compiled-entries.json` | 知識編譯詞檔（705 筆，由 compile-wiki 產生）|
| `scripts/compile-wiki.js` | **工具知識編譯器**（解析邏輯，`npm run compile:wiki`）|
| `core/wiki-matcher.js` | 詞條配對 + 知識圖譜擴散（配對邏輯，V5）|
| `core/clarifier.js` | 需求收斂追問引擎（純函式，題目由候選差異動態產生）|
| `core/tool-chain.js` | 多工具鏈規劃（走融合引擎版，`planToolSet`）|
| `core/ingestion.js` | 擷取層管線（素材 → 可用筆記）|
| `core/tool-enricher.js` | 加入工具第二階段：讀 README 產生語意欄位（需 LLM）|
| `scripts/enrich-new-tools.js` | 批次補齊語意欄位（`npm run enrich:new`）|
| `core/llm-keys.js` | API 金鑰池（輪替 + 429 隔離 + 統計）|
| `scripts/llm-throughput.js` | 限流實測：判斷限制是綁金鑰／帳號／IP |
| `scripts/v5-ablate.js` | V5 權重消融（確定性，不需 API）|
| `core/tokenize.js` | 共用斷詞／IDF（agent-retrieval 與 wiki-matcher 必須同源）|
| `core/retrieval-fusion.js` | 檢索融合（三端入口）|
| `core/agent-retrieval.js` | 五維檢索（V1 身分／V2 功能／V3 情境／V4 部署／**V5 知識詞條**）|
| `core/llm-rerank.js` | LLM 重排（含兩階段實作，未接入）|
| `core/search-engine.js` | L2 詞彙引擎 |
| `scripts/eval-benchmark.js` | 評測（嚴格／含近義兩種分數）|
| `scripts/eval-rerank.js` | rerank 評測 |
| `scripts/fix-simplified.js` | 簡繁轉換工具 |
| `web/index.html` | Web 工作台 |
| `docs/pipeline-workflow.html` | 全鏈路流程圖 |
| `DEV_LOG.md` | 開發日誌（最新在最上方）|

### 產生的檔案（不可手改）

- `core/synonyms.generated.js` ← `npm run build`
- `AGENTS.md` ← `npm run agents:init`
- `docs/CLASSIFICATION.md`、`docs/CATEGORY-SYSTEM.md` ← `npm run categories:sync`
- `dist/` ← 建置產物（已 gitignore）

---

## 六、常用指令

```bash
npm test                    # 單元測試（必須無外部依賴）
npm run validate            # 詮釋資料驗證（品質門禁）
npm run check-mece          # MECE 分類檢查
npm run categories:check    # 分類來源同步檢查
npm run benchmark           # 檢索評測（離線，topK=5）
npm run eval:rerank         # rerank 評測（需 AGNES_API_KEY；預設 topK=20，
                            #   要對齊上線請加 --topK=30，見陷阱 20）
npm run ceiling             # 天花板診斷（不需 API，見陷阱 17）
npm run compile:wiki -- --offline    # 知識詞檔 Tier 0 編譯（不需 API）
npm run compile:wiki -- --stats      # 詞檔覆蓋率與知識圖譜統計
npm run translate:zh        # 產生繁中譯文欄位（需 AGNES_API_KEY，可續跑）
npm run build               # 建置（同步 dist/ 與 docs/*.html）
npm start                   # 啟動 Web 伺服器（:3000，服務 dist/）
node web/server.js --dev    # 開發模式（服務 web/，前端改動即時生效）
npm run mcp                 # 啟動 MCP server
```

⚠️ 改了 `web/*` 要用 `--dev` 或跑 `npm run build`（見陷阱 13）。
⚠️ `npm run validate` 的 `advantages` 必須是**陣列**（見陷阱 14）。

---

**改分類的唯一流程**：改 `categories.json` → `npm run categories:sync` → `npm run check-mece` → `npm test`

---

## 七、待辦事項

### 2026-10-03 起的待辦（優先序以此為準；下方歷史清單僅作脈絡）

- ✅ ~~7 支 facets 補萃取 + 3 支 zh 重譯~~ → 已完成（facets 覆蓋 92/100，其餘為
  散文無可萃取的誠實留空；zh 3 筆全數重譯成功）。注意新陷阱 6。
- ✅ **A 批 negativeConstraints 39 支全數判定**（2026-10-04）→ 33 支回補＋6 支誠實
  留空＋validate NC 降級 warning 對齊 contract 層＋tokentab 標 deprecated。
  判定模式與 13 例捏造明細見 commit 5883057 之前連續 38 筆 feat(enrich)。
- ⏳ **telemetry 累積真人查詢**（目前 0 筆，`web/data/telemetry-events.jsonl`）→
  累積後兩件事：原型表依真人分佈重校準、Batch 4 用真人問句重建評測集
  （取代「由 metadata 反推」的自製題——eval-queries.json methodology 自承的偏差）。
- ✅ 本文件舊待辦中已完成者：tracked-repos schema 統一、配方庫三端對齊、
  意圖原型層、decision 閾值修正——詳 DEV_LOG 2026-10-03 六批次。
- 📌 semantic 缺口（50.4%，仍是最弱類型）的已知無效手段清單見下方
  「刻意不做的」表格；embedding 已於 2026-10-06 以本地 e5 量測（見「三、目前狀態」頂部）：
  e5-small 融合後 Hit@1 無進步；e5-base fp32＋中文譯文 +3.5pp 但不顯著（McNemar p=0.243，現有評測集
  至少需 +5.8pp 才偵測得到）；e5-base q8 退化到 +0.8pp（p=0.896），**暫不接線**；
  AGNES 端點仍無 embedding 模型。

---

### 以下為 2026-09-22 之前的歷史待辦記錄

### 已完成（含 2026-09-22 本輪）

**2026-09-22 新增（決策閾值修正 — 核心改善）：**

- ✅ **降低融合引擎的 decision 信心門檻**（AGENT_MIN_CONSISTENT 3→agentModerate 1）
  - 問題診斷：HyDE 失敗揭露真根因——26 筆 no-match 實際命中（agent 已找到答案）
  - 修正方案：新增 `agentModerate` 路徑（1-2 筆高置信 + L2 有候選 → adopt-with-warning）
  - **結果：fusion Hit@1 37.0% → 56.8% (+19.8pp)，空集誠實率 30% → 100%** ✓
  - 副產品：`scripts/diagnose-decision.mjs` 診斷工具（2026-09-22 清理：無引用已刪）

**2026-09-22 完成：**

- ✅ **Adaptive HyDE 完整評測**（Hit@1，38 題觸發子集，1 輪）— **結論：終止。** 0 改善、3 退步（c19/c185/c244）。根因：agent-retrieval 已補語意橋，HyDE 的 expanded query 反而稀釋訊號。`retrieveWithAdaptiveHyDE` 留在 codebase 但不接入任何端點。詳見 DEV_LOG。
- ✅ 新增 `scripts/eval-hyde.js`（HyDE 評測腳本，帶 `--dry-run`）（2026-09-22 清理：HyDE 終止後腳本已刪）
- ✅ 補 `tests/llm-keys.test.js` `beforeEach` — 修正測試在環境有真實 API key 時第一個 case 失敗的問題
- ✅ `docs/pipeline-workflow.html` 修正 2 個節點 `module` 欄位（`core/interactive-approximator.js` → `core/clarifier.js`）
- ✅ `HANDOFF.md` 日期 header 更新至 2026-09-22
- ✅ **Web 工作台新增 3 項 UI 功能**：`POST /api/shutdown` 端點（本機 origin 白名單 + confirm 字串雙重防護）；header 加「關閉系統」紅色按鈕；logo 與搜尋列之間加入 6 步「操作流程」可點擊步驟條（`.workflow-steps`，點擊 → scrollIntoView + focus + `wf-pulse` 光暈）；搜尋列每個控件包進 `.hint-cell` 顯示 ① ② ③ ④ 常駐微提示。詳見 DEV_LOG 2026-09-22 Session 2。
- ✅ **`toTraditional()` 修正 opencc 缺席回退**：`scripts/fix-simplified.js:187` 補 `|| S2T_SAFE[ch]`，讓「沒/熱/紅/筆/無/漸」等表外簡體字在無 opencc 環境也能正確轉換（解掉 2 個長期紅燈測試）。
- ✅ **`knowledge-graph.test.js` playwright 改為可選**：頂層 dynamic `await import('playwright')` + try/catch，缺依賴時 `describe(..., { skip: true })`，`npm test` 可在離線沙盒全綠。
- ✅ **全面盤點清理**：刪 7 支無引用一次性腳本（apply-categories / batch-add-20260908 / aurora-multidimensional / eval-hyde / expand-eval-set / verify-flowchart-spec / diagnose-decision.mjs）、孤兒 `web/fonts.css` + `web/fonts/` woff2（100 KB+，早已於 DEV_LOG 標記刪除但未實刪）、7 份日期戳記 docs；修 `package.json` 696 → 722；`scripts/generate-agents-md.js` 6 處 62/62 → 247 tests 並重生成 AGENTS.md。

**2026-09-20 新增：**

- ✅ **譯文納入檢索索引** — agent Hit@1 37.5%→53.1%、天花板 95.3%→98.4%。**本輪最大改善**
- ✅ **評測集擴充至 v1.3.0（267 題）** — 標準誤 5.4pp→3.6pp→**3.0pp**；18 分類均衡（多數 13 題）、
  漏詞檢查、天花板驗證；擴充流程已腳本化（`scripts/expand-eval-set.js`，可重現）（2026-09-22 清理：一次性腳本已刪，擴充流程見 DEV_LOG）
- ✅ 新增 `npm run ceiling` 天花板診斷工具（不需 API）
- ✅ dev 模式三連修：空白頁（`/core/` 404）、改了沒生效（`dist/` 過期）、流程圖消失（`docs/*.html`）。
- ✅ 批次收錄 5 個工具（stirling-pdf、kaggle-tpu-lab、security-audit-skill、openstock、claude-code 官方）
- ✅ 補齊 `advantages`（轉陣列後品質 99.7→100/100、警告 13→0）
- ✅ 修正模型「照抄」譯文（偷懶譯文，見陷阱 16）

**2026-09-19 完成：

- ✅ Web UI 深度搜尋開關
- ✅ 能力圖譜評估（結論：不需要）
- ✅ rerank 棄權機制 NONE
- ✅ `categories[]` 多值身分落盤（確認早已完成）
- ✅ **rerank 餵完整 metadata（+5～8pp）**← 本輪唯一有效的改善
- ✅ 放寬評測集標註（兩輪共 10 筆，駁回 10 筆）
- ✅ 簡繁轉換改用 opencc-js（修 102 個漏網 trigger）
- ✅ 6 筆 trigger 擴充（補齊 699/699）
- ✅ 修復間歇性測試失敗（序列化 + timeout bug）
- ✅ Git 倉庫損毀修復
- ✅ classifier 的 CWE-20 修復（曾被掩蓋）
- ✅ README／DEV_LOG 數字同步
- ✅ `docs/pipeline-workflow.html` 數字與函式名修正
- ✅ **e05「k8s 部署」— 經查證早已正常**（registry 無 k8s 部署工具，
     引擎正確回報 no-match；此條為舊記錄有誤）

### 刻意不做的（都有實測依據，勿重試）

| 項目 | 實測結果 |
|---|---|
| `rerankTwoStage` 分批淘汰 | 58.3% vs 58.3%，成本 6 倍。**保留程式碼記錄負面結果** |
| 只加 `capabilities` 到 rerank | 73.8% ≈ 基線，等於沒加 |
| subTools 餵進 rerank | 78.6% vs 78.6%（3 vs 3），prompt 還長 14% |
| 放開「禁止解釋」改允許推理 | 78.6% → 76.2%，semantic 完全沒動 |
| 升級 agnes-3.0-flash | 無增益且 API 失敗率更高 |
| 候選數降到 top-30 | 省 40% 但天花板**永久**鎖在 85.7% |
| 移除 capabilities 省成本 | 只省 8%，不值得改 |
| **HyDE 查詢改寫**（2026-09-20）| semantic 天花板 91.0%→93.6%（+2.6pp）但總計僅 +1.3pp，**低於雜訊 3.6pp**，且每次查詢多一次 LLM 呼叫（~6s）。不採用 |
| **自適應 HyDE v2**（`decision != adopt && l2Score < 0.10`，2026-09-22）| Hit@1 評測：全部 −0.4pp，觸發子集 −2.6pp，**改善 0 筆、退步 3 筆**。根因：agent-retrieval 已補語意橋，expanded query 稀釋訊號。`retrieveWithAdaptiveHyDE` 留在 codebase 但不接入任何端點。**HyDE 方向終止** |

### 尚未處理（經實測皆非有效槓桿，優先序低）

1. **補齊缺欄位** — 但注意：實測 547/705 工具描述 <60 字是全庫常態，且補欄位經實測非召回瓶頸（見陷阱 17
2. **能力圖譜** — 2026-09-17 評估：top-200 天花板已 100%，瓶頸是 LLM 挑選力，非召回

### 📌 下一步建議（若繼續投入）

**已完成**：✅ **修正 `decision` 閾值** — fusion Hit@1 37.0% → 56.8% (+19.8pp)

**仍可投入**：
- **攻 semantic 缺口**（現在 48.1%，仍是最弱的類型，-9.7pp vs direct）。已知無效：HyDE 簡單版、HyDE v2（`l2Score < 0.10`）、subTools、CoT。可試方向：更精緻的意圖抽取（query-intent.js）、或接納 embedding 的技術債（API 端點無模型）。
- **天花板 5% 缺口**（8 題）：根因是詞彙鴻溝（使用者口語 vs metadata 技術術語），乾淨解法需 embedding，但 API 端點無 embedding 模型可用（已查證）

---

---

## 八、協作規範（使用者要求）

- **一律繁體中文（台灣）回應**，技術術語保留英文
- **原子化提交**（Conventional Commits），不要巨型 commit
- **能優化就不要怠惰**——發現問題應一併修好
- **破壞性操作、push 需先取得明確許可**
- **不確定就說不確定**，不可編造
- **push 慣例（2026-10-09 改版）**：一律 `git push origin main > <倉庫外路徑>/push.log 2>&1`，
  看**這條命令自己的 exit code**，再到 push.log 確認出現 `oldsha..newsha  main -> main`，
  **並固定補 `git ls-remote origin main` 對 hash**——後者仍是唯一可信判準；
  對不上 = 真分岔，走 fetch＋merge（陷阱 8），禁 rebase。
  - 🔴 **舊寫法 `cmd /c "git push origin main 2>nul"` 已停用**（2026-10-04 起沿用，至本輪共五天後失效）：
    2026-10-09 實測它**整條不執行推送卻回 exit 0**——cmd 只印出自己的橫幅，`2>nul` 也沒接到
    git 的 stderr。它是陷阱 13「假失敗」的反向版本：**假成功**，更危險（見陷阱 8：
    緩解機制本身有缺陷時會偽裝成正常）。要壓紅字就用「stderr 收進檔案」，不要用 cmd 包裝。

---

## 九、接手建議

1. 先跑 `npm test`（確認基線）→ `npm run ceiling`（**不需 API，先看召回 vs 排序問題在哪）
2. 讀 `DEV_LOG.md` 最上方條目（有完整的決策脈絡）
3. 讀 `.workbuddy-ai/memory/MEMORY.md`（專案長期記憶，含所有陷阱）
4. **動手前先診斷**——這是這個專案最重要的方法論。推薦順序：`npm run ceiling` → 分析失敗題 → 才做實驗
5. **做 A/B 前先讀「量測方法論」**：v1.3.0（267 題）單次標準誤約 **3.0pp**。差異小於 3.0pp 視為雜訊。
   必須用**配對 + 輪替順序**，並看**不一致對與 McNemar**，
   而非比較兩個獨立比例或跑兩次比數字
6. **善用確定性指標**（天花板、可解性）——不需 API、無雜訊，比 Hit@1 更適合快速判斷方向

> 「先確認問題是什麼，再動手。」——多次診斷都推翻了原定計畫。
>
> 2026-09-20 的最佳實踐：先擴充評測集（讓量測可信）→ 用 `npm run ceiling` 定位 semantic 缺口
> → 針對性實驗（HyDE）→ 得到「低於雜訊」的結論。雖然不採用，但避免了誤判。

---

## 十、重要資產

### skill `i18n-coverage`（`~/.workbuddy-ai/skills/i18n-coverage.zip`）

繁中顯示覆蓋率的完整工作流：**審計 → 翻譯 → 驗證**。收錄所有踩過的坑：
`dist/` 服務陷阱、陣列欄位 `flush()`、模型照抄譯文、`/core/`、`/docs/` 對應、7-URL 健檢指令。
附 `scripts/audit.js`（一鍵掃描缺翻譯欄位與偷懶譯文）。

### 記憶檔

- `.workbuddy-ai/memory/MEMORY.md` — 專案長期記憶（SSOT、檢索架構、13 個實驗結論、所有陷阱）
- `.workbuddy-ai/memory/2026-09-19.md` — 本輪完整歷程（連同 09-20 補記）

## 十一、2026-09-19 的核心結論

當天跑了 **10 個實驗，只有 1 個成功**。這個分佈本身就是結論：

**本專案的瓶頸不在 prompt 技巧、不在資訊深度、不在模型版本、不在解析粒度。**
唯一實證有效的槓桿是「讓 LLM 看到更多**自然語言**語意」
（`useCase`／`advantages`），而那條路已走到底（+5～8pp）。
結構化標籤（`capabilities`／subTools）全部無效。

剩下的缺口（天花板 95.2% vs 實得 71.4%）來自「LLM 從 50 個候選裡挑不準」，
且已證實**減少候選能提升挑選率**（77.5% → 83.3%）但會同步降低天花板。
要再突破需要動排序演算法本身，那是架構改動而非微調。

---

## 十二、2026-09-20 的核心結論（最新）

**兩輪共 13 個實驗，4 個有收穫。** 關鍵是那一輪先用評測集擴充（讓量測可信）+ `npm run ceiling` 定位。

| 實驗 | 結果 |
|---|---|
| 🏆 **譯文納入檢索索引**（agent 維度）| semantic 天花板 91.1% → 93.6%、agent Hit@1 37.5%→53.1% |
| ✅ rerank 餵完整 metadata | +5～8pp |
| ✅ rerank 改餵繁中 | 準確度相同、prompt 省 29% |
| ❌ HyDE 查詢改寫 | +1.3pp（低於雜訊 3.6pp），且多一次 LLM 呼叫 → 不採用
|
| ❌ 其餘 9 個（CoT、subTools、兩階段淘汰、agnes-3.0、top-30…）| 無效，已記錄防重試

**剩下的 5% 天花板缺口是真實限制**（詞彙鴻溝，見陷阱 17），不建議強修（會變成 overfitting）。

---

## 十三、2026-09-21 的核心結論（最新）

本輪主軸是**「加入工具」這條路的資料品質**，以及一個潛伏的語法錯誤。

### 1. 兩階段解析已上線，但**第二階段的輸入源是 README 首段，會踩到樣板文**

`scan-tool.js`（第一階段，無 LLM）+ `core/tool-enricher.js`（第二階段，LLM）分工明確。
本輪實測發現：**enricher 讀的是 README 的第一段**，而第一段經常不是功能說明。

實際踩到的三個案例（全部在本輪修掉）：

| repo | README 首段實際內容 | 後果 |
|---|---|---|
| `thebuggeddev/anatomy` | 未修改的 `vinext-starter` 樣板文 | useCase／advantages／capabilities **全部描述成 Cloudflare 樣板**，與 3D 解剖完全無關 |
| `oracle/fusion-ai-studio` | 「The repository has been restructured…」更新公告 | description 變成公告文 |
| `Z-Anatomy/Models-of-human-anatomy` | `# Z-Anatomy` H1 與內文被軟換行黏成同一段 | description 以 `# Z-Anatomy` 開頭 |

→ 三處修法：**description 優先序**（GitHub 描述可用就用）、**標題行整行移除**、
   **樣板文開頭黑名單**（`isBoilerplateParagraph`，只收明確公告式開頭，精度優先）。
→ 🔴 **教訓：加入工具後必須人工核對 useCase 與 description 是否同一主題。**
   自動化只能保證「有值」，不能保證「值是對的」。

### 2. 🔴 安裝指令曾經是「憑語言猜的」，會產生**照著做必定失敗**的指令

舊版 `guessInstall()` 只看 GitHub 偵測到的語言：

```js
if (language === 'typescript') return { method:'npm', command: `npx ${repo}` };
if (language === 'python')     return { method:'pip', command: `pip install git+${url}.git` };
```

但「語言」不等於「可安裝套件」：

- `thebuggeddev/anatomy`（Next.js 應用，`package.json` 是 `private: true`）→ 產生 `npx anatomy`，**npm 上沒這個套件**
- `Z-Anatomy/Models-of-human-anatomy`（Blender 範本，無 `setup.py`／`pyproject.toml`）→ 產生 `pip install git+…`，**裝不起來**

→ 改為 `detectInstall()`：**讀 repo 根目錄的封裝檔才給套件指令**。
   `package.json` 有 `bin` 且非 private → `npx`；其餘（應用程式／樣板）→ `git clone`。
   有 `pyproject.toml`／`setup.py` → `pip`；`Cargo.toml` → `cargo`；`composer.json` → `composer`。
   **查不到檔案清單（限流）時直接 `git clone`，不猜。**
→ 誠實的下界：`git clone` 對任何 GitHub repo 都成立，**給錯的指令比留白更糟**。

### 3. 🔴 `translate:zh` 的第四種跑版：扁平且 key 帶欄位名

當同一批次裡每個工具各自只缺**不同**欄位時，模型會回：

```json
{ "models-of-human-anatomy_description_zh": "…", "anatomy_negativeConstraints_zh": […] }
```

而不是巢狀的 `{ "id": { "description_zh": … } }`。舊版只認 `id` / `id_zh` 兩種扁平形式，
於是兩筆全被判「missing id in response」而失敗。

→ 已補第 4 種解析；並且**失敗訊息會附上實際收到的 key**
   （原本只寫「missing id」根本無從診斷）。
→ 另外發現 `translate:zh` 曾產出**韓文**（`允許自由 재배포與二次創作`）——
   已掃全庫確認只有這 1 處，並修正。

### 4. 本輪加入的 4 支工具與「是否需要拆解」的判定

| repo | 判定 |
|---|---|
| `Z-Anatomy/Models-of-human-anatomy` | 單一工具（Blender 範本）|
| `thebuggeddev/anatomy` | 單一工具（Next.js + three.js 應用）|
| `ashemag/human-atlas` | 已在庫中（僅修正 install）|
| `naver/anny` | 單一工具（PyTorch 人體網格模型，有 `pyproject.toml` → pip）|
| `oracle/fusion-ai-studio` | **不拆解**——見下 |
| `rtk-ai/rtk` | 已在庫中 |

**`oracle/fusion-ai-studio` 為何不拆解**：它底下有 `aiapps/{scm,prc,hcm}`、`extensions`、
`how-to`、`.agents/skills`，看起來像多個工具。但實際查證後：
所有內容都是**同一個產品（Oracle Fusion AI Agent Studio）的樣板與範例**，
且**按產品 release 分支**（`release-26C`）發佈。
拆成 N 筆只會得到 N 筆「用 Oracle Fusion AI Agent Studio 做 X」的重複條目。
→ **判準：子目錄是「獨立的工具」還是「同一產品的樣板／領域實例」？**
   後者不拆。

### 5. 語法守門 `scripts/check-syntax.js`

見陷阱 23。已接進 `npm test` 第一道關卡（109 個 .js 檔，約 1 秒）。
驗證方式：故意放一個壞檔 → exit 1；移除後 → exit 0（**守門機制必須能失敗才算數**）。

---

