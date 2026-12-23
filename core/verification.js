/**
 * core/verification.js — 開發＋驗證雙軌（Dev／Verify Pair）
 *
 * 為什麼獨立一支
 * ──────────────────
 * 使用者把系統重新定位為「先讓 agent 擬定開發與驗證計畫，再接入本系統調度工具」。
 * 既有 planToolSet 只輸出開發工具鏈，沒有對應的驗證方式——做完一步不知道
 * 「怎麼確認這一步真的對」。本模組替每個開發步驟配對一個可執行的驗證設計，
 * 形成雙軌並列：每一步都同時回答「做什麼」與「怎麼證明做對了」。
 *
 * 設計守則
 * ────────
 * - 純函式、零 I/O、零 import：CLI / MCP / Web 共用。
 * - 不覆寫既有欄位：回傳新物件，plan.steps[i] 原有欄位完整保留，只**新增**
 *   `verify`；舊消費端忽略新欄位即可，完全向後相容。
 * - 驗證方式從工具既有欄位推導（negativeConstraints → 應該不出現的行為、
 *   useCase → 應該觀察到的結果、inputFormat/outputFormat → 契約面向），
 *   不憑空編造工具不具備的能力。
 *
 * 使用
 * ────
 *   const plan = planToolSet(tools, task);
 *   const withVerification = attachVerification(plan, tools);
 *   withVerification.steps[0].verify  // { method, check, passCriteria, failureModes, kind, concretize }
 */

/** 安全轉字串。 */
function text(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * 步驟類型 → 「可觀察的成功結果」與「可執行檢查的範例」（2026-12-23）。
 *
 * 為什麼改：2026-12-23 真實專案實測（docs/field-test-2026-12-23.md）發現舊版 passCriteria
 * 只是把工具的 useCase 重講一遍（「產出可用於『…工具用途…』」），對 agent 沒有資訊量。
 * 改成依步驟類型給「做對了會看到什麼」——這是一般開發常識，不宣稱工具具備什麼能力。
 *
 * example 只是範例，不是給定命令：系統不知道目標專案的測試框架與路徑（executable 仍為 false），
 * 由 agent 改寫成目標專案實際可執行的檢查。依序比對，第一個命中者生效；都不中就用 outputFormat 推導。
 *
 * 順序有意義：先比「意圖詞」（排程、通知、爬取、評測…），後比「工具名」（Playwright、Stripe、Actions…）。
 * 實測反例：「用 Playwright 爬取價格」若先比工具名會被當成 E2E 測試；「Slack webhook 發通知」會被當成付款。
 */
const STEP_KINDS = [
  { key: 'schedule', re: /排程|定時|cron|每日|每小時|schedule/i,
    pass: () => '排程在預定時間觸發並留下執行紀錄；失敗時有可見的錯誤訊息',
    example: '把排程暫時改成一分鐘後觸發，確認執行紀錄出現' },
  { key: 'notify', re: /通知|推播|簡訊|notification|push notification/i,
    pass: () => '觸發一次測試事件，訊息實際送達指定頻道或裝置，內容正確',
    example: '送一則測試訊息後，在頻道／裝置上確認收到' },
  { key: 'crawl', re: /爬取|爬蟲|scrap|crawl/i,
    pass: () => '抓回的內容非空且包含目標欄位；抽查 3 筆與原網頁一致',
    example: '對一個已知網址跑一次，比對抽出的欄位與網頁顯示' },
  { key: 'eval', re: /評測|評估.*(品質|準確)|ragas|忠實度|命中率|benchmark/i,
    pass: () => '在固定的評測集上跑出各指標分數並記下基準值；之後每次改動分數不低於基準',
    example: 'ragas evaluate 或自訂評測腳本，輸出各指標分數並存檔' },
  { key: 'extract', re: /擷取|抽成|抽取|結構化|extract|parse|ocr/i,
    pass: () => '抽查 3 份來源，抽出的欄位與原文一致；缺漏的欄位有明確標示，不是默默留空',
    example: '挑 3 份樣本，把輸出欄位與原文逐一對照' },
  { key: 'office', re: /excel|xlsx|pptx|powerpoint|簡報|報表|docx|word 文件/i,
    pass: () => '檔案能正常開啟，內容與輸入資料一致（筆數、數字、頁數對得上），版面沒有破損',
    example: '用程式重新讀回檔案比對筆數與加總，再開啟檢查版面' },
  { key: 'e2e',re: /e2e|端對端|playwright|selenium|cypress|detox|maestro|瀏覽器自動化.*測試|手機端.*測試/i,
    pass: (a) => `測試全數通過（0 失敗），且測試確實涵蓋「${a}」的主要流程（不是空測試或全部 skip）`,
    example: 'npx playwright test 或 pytest 全綠，並附測試報告' },
  { key: 'unit-test', re: /單元測試|unit test|測試覆蓋|tdd/i,
    pass: (a) => `新增的測試全數通過，且刻意改壞「${a}」的行為時測試會失敗`,
    example: 'npm test／pytest -q 全綠；把關鍵判斷改壞一次確認測試會紅' },
  { key: 'security', re: /弱點|漏洞|資安|安全掃描|sast|sca|vulnerab|security scan|audit/i,
    pass: () => '掃描完成，沒有 high／critical 等級的未處理項目；每個保留項目都有處理理由',
    example: 'npm audit --audit-level=high 或 trivy fs . 的結束碼為 0' },
  { key: 'deploy', re: /部署|上線|deploy|vercel|netlify|cloudflare pages/i,
    pass: () => '部署網址回應 HTTP 200，頁面顯示的是這次提交的版本（版本號或提交 SHA 對得上）',
    example: 'curl -fsS -o /dev/null -w "%{http_code}" <部署網址> 回 200' },
  { key: 'ci', re: /\bci\b|github actions|持續整合|pipeline/i,
    pass: () => 'CI 在一個新提交上自動觸發，所有工作全綠；故意放一個失敗測試時 CI 會變紅',
    example: 'gh run list --limit 1 顯示 success；gh run view 查看各工作結果' },
  { key: 'db', re: /資料表|資料庫|schema|migration|遷移|postgres|mysql|sqlite/i,
    pass: () => '在乾淨的資料庫上套用成功，資料表結構與設計一致；寫入一筆測試資料能正確查回',
    example: 'npx prisma migrate status／alembic current，再用一句 SELECT 查回資料' },
  { key: 'payment', re: /付款|金流|訂閱|stripe|webhook|checkout/i,
    pass: () => '用服務的測試模式完成一筆交易；webhook 回應 200，訂單或訂閱狀態正確更新',
    example: 'stripe trigger checkout.session.completed 後檢查 webhook 日誌與資料庫狀態' },
  { key: 'review', re: /審查|code review|\breview\b/i,
    pass: () => '審查意見逐條處理或回覆，沒有未解決的阻擋項',
    example: 'gh pr view --comments 確認意見都已處理' },
  { key: 'ui', re: /\bui\b|元件|介面|頁面|畫面|前端|component|後台/i,
    pass: (a) => `「${a}」的畫面能正常渲染與互動，並有截圖或元件測試佐證`,
    example: '啟動開發伺服器截圖，或用元件測試驗證主要互動' },
];

/** outputFormat → 成功結果（步驟類型都沒命中時的後備） */
function passByOutput(outputFormat, action) {
  if (/測試報告/.test(outputFormat)) return { pass: `測試全數通過（0 失敗），且涵蓋「${action}」`, example: '執行測試指令並附報告' };
  if (/HTML|Markdown|Cleaned/i.test(outputFormat)) return { pass: '產出內容非空、包含目標資訊；抽查 3 筆與來源一致', example: '抽查產出與來源比對' };
  if (/JSON|LLM/i.test(outputFormat)) return { pass: '輸出能解析成預期結構（欄位齊全、型別正確）；抽查 3 筆內容正確', example: '用 JSON schema 驗證輸出' };
  if (/PPTX|PDF|多媒體/i.test(outputFormat)) return { pass: '檔案能正常開啟，頁數與內容對應輸入資料，版面沒有破損', example: '開啟產出檔逐頁檢查' };
  return { pass: `「${action}」的結果可以被觀察到：產物（檔案、資料或服務）存在，內容符合預期`, example: '用一個指令或請求確認產物存在且內容正確' };
}

/** 判定步驟類型（以 action 為主；不命中回傳 null） */
export function classifyStepKind(action) {
  const a = text(action);
  return STEP_KINDS.find((k) => k.re.test(a)) || null;
}

/**
 * 從單一步驟的既有欄位推導驗證設計。
 *
 * @param {object} step - plan.steps[i]（含 action / recommendedTool / inputFormat / outputFormat）
 * @param {object[]} tools - 完整工具庫（用來查完整 tool 欄位）
 * @returns {{method: string, check: string, passCriteria: string, negativeCheck: string,
 *   failureModes: string[], kind: string|null, executable: false, concretize: string}}
 */
export function deriveVerification(step, tools = []) {
  const action = text(step && step.action) || '該步驟';
  const outputFormat = text(step && step.outputFormat) || '可檢查的產出';
  const toolId = step && step.recommendedTool && step.recommendedTool.id;
  const full = (Array.isArray(tools) ? tools : []).find((t) => t && t.id === toolId) || {};

  const negatives = Array.isArray(full.negativeConstraints_zh) && full.negativeConstraints_zh.length
    ? full.negativeConstraints_zh
    : (Array.isArray(full.negativeConstraints) ? full.negativeConstraints : []);

  const kind = classifyStepKind(action);
  const { pass, example } = kind
    ? { pass: kind.pass(action), example: kind.example }
    : passByOutput(outputFormat, action);

  const toolName = text(full.name) || text(step && step.recommendedTool && step.recommendedTool.name);
  const method = toolName
    ? `用「${toolName}」完成「${action}」後，依通過條件實際執行一次檢查並記錄結果`
    : `完成「${action}」後，依通過條件實際執行一次檢查並記錄結果`;

  // 失敗模式取自工具的禁用場景：這是工具資料裡真正有的資訊（最多 3 條，避免灌爆回應）
  const failureModes = negatives.slice(0, 3).map((n) => text(n)).filter(Boolean);

  return {
    method,
    check: `銜接檢查：下一步能直接使用本步產出（${outputFormat}），不需要手動修補`,
    passCriteria: pass,
    negativeCheck: failureModes.length
      ? `確認未落入禁用場景：${failureModes[0]}`
      : '確認沒有把該工具用在它不支援的場景',
    failureModes,
    kind: kind ? kind.key : null,
    // 通過條件是「做對了會看到什麼」，不是命令——系統不知道目標專案的測試框架與路徑，
    // 硬給命令就是編造。example 只是範例，由 agent 改寫成目標專案實際可執行的檢查。
    executable: false,
    concretize: `把「${action}」的通過條件改寫成目標專案可執行的檢查（例：${example}），完成此步即執行，回報實際執行的指令與結果`,
  };
}

/**
 * 為整個工具鏈附加驗證軌，回傳新物件（不改寫傳入的 plan）。
 *
 * @param {object} plan - planToolSet 的回傳值
 * @param {object[]} tools - 完整工具庫
 * @returns {object} 與 plan 同形狀，steps[i] 多出 verify 欄位
 */
export function attachVerification(plan, tools = []) {
  if (!plan || !Array.isArray(plan.steps)) return plan;
  return {
    ...plan,
    steps: plan.steps.map((step) => ({
      ...step,
      verify: deriveVerification(step, tools),
    })),
    verificationMode: 'dev+verify paired',
  };
}
