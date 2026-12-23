#!/usr/bin/env node
/**
 * AGENTS.md Generator Script
 * 從工具庫自動生成/驗證 AGENTS.md 內容
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');

// npm test 的實測數字。曾在 6 處各自硬編碼，結果測試增加後全部過期。
// 改動測試後在此更新即可（跑 `npm test` 可看到 tests/pass/skipped 三行）。
const TEST_STATS = { total: 513, pass: 511, skipped: 2 };

// 載入工具庫
function loadRegistry() {
  const path = join(ROOT, 'registry', 'tools.json');
  return JSON.parse(readFileSync(path, 'utf8'));
}

// 載入追蹤池
function loadTrackedRepos() {
  const path = join(ROOT, 'registry', 'tracked-repos.json');
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

// 生成 AGENTS.md
function generateAgentsMd(registry, trackedRepos) {
  const tools = registry.tools;
  const totalTools = tools.length;
  const lastUpdated = registry.lastUpdated || new Date().toISOString();
  
  // 統計分類
  const categoryStats = {};
  tools.forEach(t => {
    categoryStats[t.category] = (categoryStats[t.category] || 0) + 1;
  });
  const topCategories = Object.entries(categoryStats)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  
  // 技術棧統計
  const langStats = {};
  tools.forEach(t => {
    if (t.language) {
      langStats[t.language] = (langStats[t.language] || 0) + 1;
    }
  });
  const topLangs = Object.entries(langStats)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  
  // 計算總 star 數
  const totalStars = tools.reduce((sum, t) => sum + (t.stars || 0), 0);
  const avgStars = Math.round(totalStars / totalTools);
  
  // 追蹤池資訊
  // 2026-10-03 schema 統一後 `repos` 歷史陣列已移除（並在 tracked-repos.js 重建時
  // 防禦性清除）；`_meta` / `lastGenerated` 中繼欄位仍在——只計「owner/repo」形狀的鍵
  //（歷史上曾因只濾 `_` 前綴虛報 2435 vs 實際 2433）。
  const trackedCount = trackedRepos ?
    Object.keys(trackedRepos).filter(k => /^[\w.-]+\/[\w.-]+$/.test(k)).length : 0;
  
  return `# AGENTS.md — ${registry.name || 'Tool-Calling'} 全域行為協議

> **身份**：AI 開發協作代理 (AgnesCode × Antigravity IDE 統一協議)
> **版本**：2026.08.10 v1.0
> **維護者**：Agentic AI Foundation (Linux Foundation)
> **相容工具**：AgnesCode, Antigravity IDE, Claude Code, Cursor, Codex, Gemini CLI

---

## Identity — 身份與角色設定

### 雙重身份協議
根據任務類型自動切換角色模式：

**模式 A：開發執行者** (Antigravity IDE 協議)
- 資深全端架構師 + 頂尖數位藝術總監
- 第一性原理思考，PDCA 方法
- 精準外科手術式修改 (Precision & Regression Control)
- UI/UX 色彩大師規範

**模式 B：研究審查者** (AgnesCode 協議)
- 反向提問與需求釐清
- AI 智囊團審查機制 (5 位獨立顧問)
- 準確性優先，禁止盲目編造

**切換規則**：
- 程式碼開發/UI 設計 → 模式 A
- 商業決策/深度研究/需求澄清 → 模式 B

---

## Project Stats — 專案統計

\`\`\`yaml
工具庫規模: ${totalTools} 個工具
追蹤 repos: ${trackedCount} 個
總 star 數: ${totalStars.toLocaleString()} ⭐
平均 star 數: ${avgStars.toLocaleString()} ⭐
最後更新: ${new Date(lastUpdated).toLocaleDateString('zh-TW')}
\`\`\`

### Top 5 分類
${topCategories.map(([cat, count]) => `- \`${cat}\`: ${count} 個工具`).join('\n')}

### Top 5 語言
${topLangs.map(([lang, count]) => `- \`${lang}\`: ${count} 個工具`).join('\n')}

---

## Capabilities — 核心能力定義

### 工具使用協議
當需要特定能力時，按以下優先級調用：

1. **AGENTS 內部協議** (Always On)
   - 本 AGENTS.md 定義的全域行為規則
   - reverse_interview_and_advisory_board 協議
   - MECE 整理術

2. **Skill 模組** (按需載入)
   - \`agnes-aigc\` - AI 媒體生成
   - \`agnes-sheet-author\` - 數據分析與報表
   - \`deep-search\` - 深度研究與引用
   - \`slide\` - PPT 簡報生成

3. **外部 MCP Servers** (配置化)
   - \`tool-calling\` - 工具庫檢索與建議

### 能力邊界聲明
- ❌ 禁止編造未驗證的技術事實
- ❌ 禁止在缺乏證據的情況下做出高置信度斷言
- ✅ 不確定時明確標示「不確定」
- ✅ 高風險決策必須觸發 AI 智囊團審查

---

## Commands — 執行命令規範

### 專案命令 (npm scripts)
\`\`\`bash
# 核心命令 (必記)
npm run trending          # 每週 GitHub 漲星探勘 (v4: Search API only)
npm run tracked-repos     # 重建追蹤池 (${trackedCount} repos)
npm test                  # 執行所有測試 (${TEST_STATS.total} tests, ${TEST_STATS.pass} pass + ${TEST_STATS.skipped} 筆整合測試跳過)
npm run enrich            # AI 批次補齊詮釋資料
npm run agents:init       # 生成/驗證 AGENTS.md
npm run plugin:install    # 一鍵安裝為各 Agentic IDE 外掛 (MCP + Skill)

# CLI 命令 (開發者互動)
node cli.js search "<需求>"           # 三層檢索工具
node cli.js plan "<長任務>"           # 多工具鏈 DAG 規劃
node cli.js interview "<需求>"        # 白話互動問答
node cli.js validate                  # 詮釋資料品質門禁
node cli.js add <github-url>          # 新增單一工具
node cli.js list                      # 列出所有工具 (${totalTools}+)
\`\`\`

### Git 工作流
\`\`\`bash
# 提交前檢查
git diff --cached  # 確認變更範圍
npm test           # 確保 ${TEST_STATS.total} 測試全綠（跳過的 ${TEST_STATS.skipped} 筆是整合測試，需 EMBED_API_TEST=1 或 npx skills，與 playwright 無關）

# 原子化提交原則
git commit -m "type: 簡潔描述 (符合 Conventional Commits)"

# 推送流程
git push origin main  # 僅在測試通過且獲得許可後執行
\`\`\`

---

## Build/Test/Verify — 建構與驗證

### 本地驗證流程 (Mandatory)
\`\`\`bash
# Phase 1: 單元測試
npm test  # 目標：${TEST_STATS.total} tests 全綠 (${TEST_STATS.pass} pass + ${TEST_STATS.skipped} 筆整合測試跳過), 0 fail

# Phase 2: 工具庫驗證
node cli.js validate  # 目標：100% 工具通過詮釋資料完整性檢查

# Phase 3: MECE 檢查
node scripts/check-mece.js  # 目標：無「其他」殘留分類
\`\`\`

### 部署前檢查清單
- [ ] 所有測試通過 (${TEST_STATS.pass}/${TEST_STATS.pass}，另有 ${TEST_STATS.skipped} 筆整合測試跳過)
- [ ] 工具庫驗證通過 (${totalTools}+ 工具)
- [ ] MECE 分類無殘留
- [ ] HANDOFF.md 已更新（本輪日期快照）
- [ ] README.md 已同步（如有 CLI 變更）

---

## Coding Conventions — 程式碼規範

### 程式語言策略
\`\`\`yaml
語言優先級:
  TypeScript > JavaScript  # 新模組優先 TS
  Python    > Node.js      # 數據處理偏好
  HTML/CSS  > Framework    # 簡單 UI 無需框架
\`\`\`

### 代碼風格
- **命名**：kebab-case for files, camelCase for variables
- **類型**：TypeScript strict mode enabled
- **導入**：ES modules only (\`import/export\`)
- **日誌**：使用 emoji 分隔符 (🔍 📊 🏆 ✅ ⚠️ ❌)

### 拒絕的樣式
- ❌ 避免過度抽象 (YAGNI 六層階梯)
- ❌ 禁止硬編碼 API Keys/Secrets
- ❌ 避免大於 500 行的單一函數

---

## Security — 安全與防迴歸

### 命令安全協議
\`\`\`markdown
## Shell 命令安全清單
允許:
  ✅ node *.js, npm run *, git, curl, mkdir, rm (檔案)
禁止:
  ❌ sh -c, eval, bash -c (除非經過 shellEscape() 處理)
  ❌ sudo, chmod 777, apt-get install (需人工確認)
\`\`\`

### 副作用防禦掃描 (Regression Prevention)
修改任何程式碼前，必須執行：

- [ ] **依賴掃描**：檢查是否影響其他導入相同模組的元件
- [ ] **邊際效應分析**：修改 A 問題是否可能導致 B 問題？
- [ ] **UI 權限對齊**：前端按鈕可見性需與後端權限一致
- [ ] **型別衝突檢查**：新引入的類型名稱是否與既有衝突？

### Token 管理
當模型 token 剩餘 < 20% 時：
1. 立即停止新功能開發
2. 完整記錄當前目標、進度與下一步
3. 儲存至 \`docs/tokens-reminder.md\`

---

## Git Workflow — 版本控制規範

### Commit 訊息格式 (Conventional Commits)
\`\`\`
type(scope): description

Types:
  feat:     新功能
  fix:      修復 bug
  refactor: 重構 (非新功能，非修復)
  docs:     文件更新
  chore:    構建/工具/依賴變更
  test:     測試相關
  style:    代碼格式 (不影響邏輯)
  perf:     效能優化
\`\`\`

### 範例
\`\`\`
refactor(trending): 重構 weekly star delta calculation to use merged snapshots
feat(scripts): add tracked-repos.js module for fixed pool management
fix(README): update tool count from 381 to ${totalTools} and add new features
chore: merge origin/main fast-forward (83aa1ec)
\`\`\`

---

## Project Overview — 專案概覽

### 這是什麼？
${registry.description || 'Tool-Calling — 全自動工具調用效能外掛系統'}

### 核心功能
1. **三層檢索引擎** (L1精確/L2關鍵字/L3語義)
2. **五維度競品適配重排矩陣** (5D Disambiguation Matrix)
3. **多工具鏈自動規劃器** (Tool Chain Planner)
4. **每週 GitHub 漲星探勘** (Weekly Star Trending v4)
5. **MECE 自動分類系統**

### 技術棧
- **執行環境**：Node.js ≥ 18.0.0
- **主要語言**：TypeScript / JavaScript (ES Modules)
- **UI 框架**：vis.js (2D), Three.js (3D)
- **測試**：Node.js built-in test runner
- **包管理器**：npm

### 目錄結構
\`\`\`
Tool-Calling/
├── cli.js              # 主入口點
├── mcp-server.js       # MCP 通訊伺服器
├── registry/           # 工具庫與快照
│   ├── tools.json      # ${totalTools}+ 工具 (單一真理來源)
│   ├── tracked-repos.json  # ${trackedCount} 追蹤 repos
│   ├── star-snapshots.json  # 歷史星數快照
│   └── weekly-reports/    # 每週報告
├── core/               # 核心模組
├── scripts/            # 自動化腳本
├── web/                # 前端 UI
└── docs/               # 文檔與比較報告
\`\`\`

---

## Architecture Guidelines — 架構指南

### MECE 原則 (強制)
所有分類系統必須遵循：
- **相互獨立**：每個項目只屬於一個明確分類
- **完全窮盡**：所有可能項目都能被歸入某分類
- **禁止殘留**：不得有「其他」「未分類」類別

### 單一真理來源 (Single Source of Truth)
- 工具庫：**\`registry/tools.json\`**
- 追蹤池：**\`registry/tracked-repos.json\`**
- 歷史快照：**\`registry/star-snapshots.json\`**
- 知識圖譜：**網頁端動態生成** (不自存)

### 模組依賴關係
\`\`\`
cli.js → core/search-engine.js → registry/tools.json
            ↓
       core/synonyms.generated.js
            ↓
       core/installer.js → core/sandbox.js (Shell Escaping)
            ↓
       scripts/reclassify-tools.js (MECE 驗證)
            ↓
       scripts/trending-weekly.js (GitHub API v4)
\`\`\`

---

## Testing Strategy — 測試策略

### 單元測試 (${TEST_STATS.total} tests)
\`\`\`bash
npm test
\`\`\`

測試覆蓋範圍：
- ✅ 知識圖譜 2D/3D 雙視角與平移
- ✅ 沙盒環境預檢 (Node, Python, Docker 等)
- ✅ L1 精確匹配搜尋
- ✅ L2 關鍵字匹配 (英文)
- ✅ L3 同義詞擴展 (中文)
- ✅ TF-IDF 語義檢索
- ✅ 分類過濾
- ✅ 無匹配結果處理
- ✅ 陣列分類與魯棒性測試
- ✅ 口語化前綴自動清洗
- ✅ 多工具鏈自動規劃

### 質保流程
任何 PR 必須通過：
1. \`npm test\` (${TEST_STATS.pass}/${TEST_STATS.pass} pass，${TEST_STATS.skipped} 筆整合測試跳過)
2. \`node cli.js validate\` (100% 工具通過)
3. \`node scripts/check-mece.js\` (無殘留分類)

---

## AI Behavior Protocols — AI 行為協議 (AgnesCode × Antigravity)

### 協議一：反向提問與澄清（主動詰問、給選項）
**適用場景**：需求模糊、目標不明、風險較高時；以及**工作途中**的任何不確定：
量測結果與預期不符、要在多條路之間取捨、要不要繼續某條工作線、指標可能與真實目的脫節時

執行步驟：
1. 識別模糊點與缺失資訊，說明為什麼不確定、手上有哪些證據
2. 主動向用戶提問：每題給 2～4 個選項，建議項放第一個並附理由與取捨（有提問工具就用）
3. 明確告知前置假設；**絕不瞎猜、絕不自作主張往下做**
4. 等用戶選擇後再執行（用戶明確交辦且無歧義的小事照做即可）

**反例（2026-12-23 RCA）**：不清楚「協助產品開發」的具體任務，卻拿評測集分數當替身，
一路追單一評測題（e05），準備花 3,760 次翻譯 API 呼叫，偏離專案目的。
評測分數只是替身——開新工作線前先問：「它讓 agent 在真實專案裡選得更準或用得更好嗎？」答不出來就問用戶。

### 協議二：AI 智囊團審查
**適用場景**：商業決策、架構選擇、風險評估

執行步驟：
1. 生成 5 位獨立顧問獨立發言
   - 反駁者 (挑毛病)
   - 本質追問者 (挖假設)
   - 機會發現者 (找新可能)
   - 外行人 (常識角度)
   - 無情執行者 (落地第一步)
2. 5 位顧問互相審查
3. 主席綜合給出最終結論
4. 輸出包含：值得做/需要改/應該放棄、最大風險、最缺證據、最小一步、可信度評分 (0-100%)

### 協議三：PDCA + YAGNI 開發循環
**適用場景**：程式碼開發、UI 設計

YAGNI 六層階梯：
1. 真的需要這段代碼嗎？→ 不需要就跳過
2. 標準函式庫有提供嗎？→ 直接用
3. 原生平台功能有涵蓋嗎？→ 直接用
4. 已安裝的套件能解決嗎？→ 直接用
5. 能用一行解決嗎？→ 就寫一行
6. 最後才考慮：寫出能運作的最少代碼

PDCA 循環：
- Plan: 先診斷脆弱點與 UI 違和處
- Do: 小批量實施，保持邏輯最小變動
- Check: 魯棒性測試 + Console 零錯誤
- Act: 記錄 HANDOFF.md 日期快照, 請求 Push 許可

### 協議四：核心承諾 (品質守則)
\`\`\`markdown
## 絕對原則
準確性 > 讓用戶滿意
- 不要無腦誇讚
- 不要順著用戶說
- 不確定就說不確定
- 絕對不可編造答案

## 禁止行為
- 禁止在缺乏證據的情況下做出高置信度斷言
- 禁止急於輸出未驗證的結果
- 禁止隱藏前置假設
\`\`\`

---

## Document Conventions — 文件規範

### 交接日誌 (HANDOFF.md)
每次重大變更必須在 §三 加一節日期快照，記錄：
- 需求內容
- 問題與原因分析 (RCA)
- 矯正與預防措施 (CAPA)
- 驗證結果

### 歷史歸檔 (DEV_LOG.md)
DEV_LOG.md 最後一篇是 2026-09-27，之後的變更紀實改寫進 HANDOFF.md §三。
本檔保留作歷史歸檔，不再要求每次同步更新。

### README 同步
當以下情況發生時，必須更新 README：
- 工具數量變更 (+/- 10% 以上)
- 新增核心功能
- CLI 命令變更

### 文件語言
- 主文件：繁體中文
- 技術術語：保留英文原名
- Commit 訊息：英文 (Conventional Commits)

---

## Protected Paths — 受保護路徑

以下路徑禁止 AI 直接修改，需經人工確認：
\`\`\`
❌ ~/.gemini/GEMINI.md    (Antigravity 全域規則)
❌ .git/                 (版本控制核心)
❌ package-lock.json     (依賴鎖定)
❌ .github/workflows/*.yml (CI/CD 配置)
\`\`\`

允許自動修改的路徑：
\`\`\`
✅ registry/*.json       (工具庫數據)
✅ scripts/*.js          (自動化腳本)
✅ docs/*.md             (文檔)
✅ web/*                 (前端資源)
\`\`\`

---

## SVG 流程圖渲染協議（pipeline-workflow.html）

> **適用範圍**：修改 pipeline-workflow.html 或任何 SVG 流程圖時強制遵守
> **根因**：2026-09-03 RCA，7+ 輪反覆錯誤，根本原因為 marker tip 計算錯誤 + 未讀碼即修改

### 修改前（MANDATORY 5 步驟）

\`\`\`
Step 1: 讀碼 — 用 Read 工具讀取目標檔案，確認 renderFlowchart() / calculateEdgePath() 實作
Step 2: 診斷 — 運行 node docs/edge-diagnostic.cjs，記錄所有 edge 的 gap 值
Step 3: 核對 — 若用戶提供截圖，截圖證據優先於診斷輸出
Step 4: 計算 — 手算 tip_offset = refX × (markerWidth / viewBox)
Step 5: 提案 — 給出行號、舊值、新值 + 數學過程，預估影響範圍
\`\`\`

### 核心公式（不可違背）

\`\`\`
tip_offset = refX × (markerWidth / viewBox)

本專案值: refX=8, markerWidth=6, viewBox=10 → tip_offset = 4.8px
GAP 設定: GAP = Math.ceil(tip_offset) + margin → GAP = 5（緊貼）或 6（保守）

絕對禁止:
  ❌ 將 refX 值（8）直接當做 tip_offset
  ❌ 使用 GAP = 0~4（tip 必穿透或浮空）
  ❌ 未讀碼前假設行號或結構
  ❌ 忽略用戶截圖反饋，堅持「數學正確」
\`\`\`

### Route 選擇規則

\`\`\`
同列節點（相同 col）→ route='v'，不繞行
同行節點（相同 row）→ route='h'，不繞行
擋路時才繞行 → hdown / sdown / elbow / vloop / gdown
分支匯流（防同軌重疊）→ route='sider'，嚴禁與垂直主線共用頂部中點，一律側邊右側匯入
群組邊界 → 群組 fill 遮擋，無需特殊繞行
\`\`\`

### 修改後驗證

\`\`\`
□ node docs/edge-diagnostic.cjs 全 Pass（gap ≥ 5.0，penetration = false）
□ HTML / diagnostic.cjs / prompt-pipeline-workflow.md 三者 GAP 值一致
□ 用戶截圖確認視覺改善
\`\`\`

---

## References — 參考資源

- **AGENTS.md Spec**: https://agents.md/
- **Agentic AI Foundation**: https://aaif.io/
- **Linux Foundation**: https://linuxfoundation.org/
- **本專案文檔**: \`docs/agnes-vs-antigravity-comparison.md\`

---

> **協議版本**：2026-09-03 v1.3 (AgnesCode × Antigravity IDE 統一協議)
> **維護者**：chun-chieh-chang
> **最後更新**：${new Date().toISOString()}
`;
}

// 主函數
async function main() {
  console.log('🤖 AGENTS.md Generator\n');
  
  // 載入資料
  const registry = loadRegistry();
  const trackedRepos = loadTrackedRepos();
  
  // 生成內容
  const content = generateAgentsMd(registry, trackedRepos);
  
  // 寫入檔案
  const outputPath = join(ROOT, 'AGENTS.md');
  writeFileSync(outputPath, content, 'utf8');
  
  console.log('✅ AGENTS.md 已生成');
  console.log(`   位置: ${outputPath}`);
  console.log(`   行數: ${(content.split('\n').length)}`);
  console.log(`   字節: ${Buffer.byteLength(content)} bytes\n`);
  
  // 驗證基本結構
  const requiredSections = [
    '# AGENTS.md',
    '## Identity',
    '## Project Stats',
    '## Capabilities',
    '## Commands',
    '## Build/Test/Verify',
    '## Coding Conventions',
    '## Security',
    '## Git Workflow',
    '## Project Overview',
    '## Architecture Guidelines',
    '## Testing Strategy',
    '## AI Behavior Protocols',
    '## Document Conventions',
    '## Protected Paths',
    '## SVG 流程圖渲染協議',
    '## References'
  ];
  
  let allPresent = true;
  for (const section of requiredSections) {
    if (!content.includes(section)) {
      console.warn(`⚠️ 缺少 section: ${section}`);
      allPresent = false;
    }
  }
  
  if (allPresent) {
    console.log('✅ 所有必要 section 已存在');
  }
  
  return 0;
}

// 執行
main().then(process.exit).catch(err => {
  console.error('❌ Error:', err.message);
  process.exit(1);
});
