#!/usr/bin/env node
/**
 * check-traditional.js — 繁體中文（TW）書寫門禁
 *
 * 為什麼需要這支腳本
 * ──────────────────
 * 本專案的中文欄位契約是「英文供檢索、*_zh 供繁體顯示」，開發者寫的
 * 註解／log／文件也應全用繁體。但簡體字一直是靠人工發現後逐批修正
 * （2026-09-19 補 triggers、2026-09-25 補註解與 log），沒有常態檢查就會復發。
 *
 * 偵測器直接沿用 fix-simplified.js 的 findSimplified()：那是專案內唯一的
 * 「什麼算簡體字」來源（主表 S2T ＋ 無歧義補充表 S2T_SAFE）。它刻意保守
 * （簡繁同形字不報、歧義字 台/干/后/復… 不報），所以不會把「跨平台」
 * 「減少干擾」這類正確繁體誤判成違規。
 *
 * 四種範圍 ＋ 一個範圍選項
 * ───────────────────────
 *   （預設）       檢查相對 HEAD 的新增行 ＋ 未追蹤檔全文 → 抓剛寫出來的瑕疵
 *   --range <rev>  改比對指定 git 範圍，例：--range HEAD~5..HEAD
 *   --full [路徑]  整檔掃描（不給路徑＝所有原始碼與文件；路徑可為目錄）→ 最嚴格
 *   --commits <r>  掃 commit 範圍的訊息（git log 也是專案內長期留存的文字）
 *   --code         通用範圍選項：只留 core/ scripts/ web/ tests/
 *
 * npm test 跑的兩條：預設模式（文件的新增行也在內）＋ `--full --code`。
 * 文件不進 `--code` 的理由：DEV_LOG／HANDOFF／docs 裡殘留的簡體字**全部**是
 * 「引用簡體 bug 本身」的歷史文字（節錄的簡體分類名、簡體字形對照等），
 * 改了等於塗掉紀錄；但它們的新增行仍受預設模式管轄。
 *
 * 🔴 2026-11-01：npm test 改跑**三條**——新增 `--full registry/`。
 * 決策二（registry 納入檢查）的落點：過去 registry 是門禁的完全盲區，
 * 而 tools.json 的 `_zh` 欄位正是繁中 UI 直接顯示給使用者的文字。
 * 把它獨立成一條命令（而不是併進 `--code`）的理由：`--code` 的既有語意是
 * 「原始碼目錄」，混進資料層會讓「程式寫錯字」與「資料殘留簡體」兩種
 * 不同成因的紅燈混在同一個標籤裡，難以分辨。獨立後失敗訊息自帶成因。
 *
 * 豁免機制（刻意引用簡體字的情況）
 * ──────────────────────────────
 * 有些簡體字是**資料**而非書寫瑕疵：檢索關鍵字（core/search-engine.js 收了
 * open-source 的簡體寫法）、分類正字串、測試 fixture。這些行用行內標記豁免：
 *     const KW = ['⋯⋯'];   // allow-simplified：L2 檢索關鍵字，轉了會查不到
 * 整個檔案都是對照表的（如 fix-simplified.js 本體）改用檔頭標記：
 *     // check-traditional: skip-file —— 本檔定義簡繁對照表
 * 標記寫在被豁免的檔案裡，會出現在 diff 中，因此豁免本身可稽核。
 *
 * 「掃描 0 個檔案」的處理（2026-10-15 第七輪 Q6=A）
 * ─────────────────────────────────────────────
 * 門禁最危險的失效不是漏報，而是**假綠**：輸入是空的、路徑不存在、或副檔名不在
 * SCAN_EXTENSIONS 內，都可能讓掃描範圍變成 0 個檔案，卻照樣印「未發現簡體字」並回 0。
 * 實例見 HANDOFF 陷阱 27（把 commit 訊息匯出成 .txt 再餵進 --full，得到
 * 「掃描 0 個檔案 ＋ exit 0」）。
 *   · 指定了目標（--full 帶路徑／--full 不帶路徑但 repo 沒有原始碼／--commits 沒有提交）
 *     而實掃 0 個檔案 → **視為失敗**（exit 1）。
 *   · diff 模式在乾淨工作區本來就沒有新增行可檢 → 不算失敗，但訊息改成明確的
 *     「無事可檢」，與「檢查通過」分開，兩者不再共用同一句話。
 * 位置參數在 diff 模式過去會被默默忽略（餵了檔案卻什麼都沒檢查），現改為升級成整檔掃描。
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findSimplified, usingOpenCC } from './fix-simplified.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const LINE_ESCAPE = 'allow-simplified';
const FILE_ESCAPE = 'check-traditional: skip-file';

// ── 語境相依字已改由 findSimplified 自行判斷（2026-11-01）────────────────
// 舊版這裡有一組 GATE_AMBIGUOUS，把該字整個從報警名單排除，理由是它在 TW 公文裡
// 有合法的「核准／獲准」用法——但那等於**連簡體的「准確」也不報**， // allow-simplified：引用簡體字形本身
// 守門因此對該字完全失明（陷阱 19 的循環盲區的另一種形狀）。 // allow-simplified：引用簡體字形本身
//
// 現在 findSimplified 改用 opencc 的詞組級輸出做上下文判定：
//   簡體的「准確」→ opencc 改成「準確」→ 報 ✅                    // allow-simplified：引用簡體字形本身
//   「核准／獲准／准許」→ 屬合法繁體用法 → 不報 ✅                // allow-simplified：引用簡體字形本身
// 因此這組例外可以安全移除，恢復對該字的偵測能力。

// 整檔豁免的目錄／檔案：產物（打包產物、依賴）與刻意收錄簡體的資料。
//
// 🔴 2026-11-01：registry 的**資料層自此納入門禁**——tools.json / zh-translation-state.json /
// compiled-entries.json 是使用者實際看到的文字（繁中 UI 直接顯示 _zh 欄位），
// 過去完全不掃，等於這一層沒有任何防護。以下子路徑仍排除，各有明確理由。
const SKIP_PATH_PATTERNS = [
  // 歷史快照：不可變更的過去狀態，掃了只會永遠紅。
  /^registry\/backups\//,
  // 歷史週報產物（自動生成的過往報告）。
  /^registry\/weekly-reports\//,
  // 分類關鍵詞表**刻意收錄簡體檢索詞**（「论文|論文|文献|學術|学术」）， // allow-simplified：引用簡體檢索詞本身
  // 那是為了讓使用者輸入簡體時也能命中——簡體字是功能的一部分，不是缺陷。
  /^registry\/categories\.json$/,
  // 同上（分類提案含簡體別名做匹配用）。
  /^registry\/category-proposals\.json$/,
  // 漲星探索的**原始發現稿**：trending 寫入的未經清洗 LLM 描述，
  // 只作暫存，入庫進 tools.json 前會另做清洗與語意補齊。
  /^registry\/weekly-trending\.json$/,
  /^dist\//,
  /^node_modules\//,
  /^package-lock\.json$/,
  /^\.temp\//,
  // 評測輸出檔是 harness 產物（tee 擷取的機器輸出，內含評測集刻意保留的簡體查詢字串），非代碼散文。
  /^docs\/benchmarks\/.*\.txt$/,
  // 產生的知識圖譜 HTML：內容是 registry 的機器傾印，由
  // `node scripts/generate-knowledge-graph.js` 產生。**用路徑排除而非行內標記**——
  // 標記會被下一次重建覆蓋，那種豁免等於不存在（第八輪 Q2=A）。
  // 註：資料面已於同輪清洗，這裡排除是為了讓「資料再度變髒」時門禁仍能專注在
  // 人手寫的內容上，而不是對著產物空轉。
  /^docs\/knowledge-graph\.html$/,
];

// --full 的副檔名範圍
const SCAN_EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.md', '.html', '.json'];

// --code 只限縮到原始碼目錄：這裡的簡體字會**靜默破壞檢索與測試**，
// 因此必須常年維持零違規。文件（DEV_LOG／HANDOFF／docs／README）裡殘留的
// 簡體字全是「引用簡體 bug 本身」的歷史文字，屬於刻意內容，不列入門禁。
const CODE_PATH = /^(core|scripts|web|tests)\//;

/** true 表示該路徑屬於資料檔／產物，任何模式都不掃。 */
export function isSkippedPath(relPath) {
  return SKIP_PATH_PATTERNS.some((re) => re.test(relPath));
}

/** 回傳該行是否已被豁免（行內標記，或檔頭 skip-file 標記）。 */
// JSON 的 "subpath" 欄位是上游倉庫的真實資料夾路徑（例：子技能目錄名本身就是簡體），
// 不是給使用者看的文字；轉成繁體會讓路徑指向不存在的資料夾。JSON 不能寫行內註解，所以按欄位名豁免。
// （2026-12-23：重掃 skill 集合時 my-skills/07-微信自動化 這類路徑擋住 npm test。） // allow-simplified：說明用
// 翻譯快取（subtool-zh-state.json）以同一個路徑當物件的鍵，獨佔一行："a/b/c": {——鍵含「/」才算路徑，
// 譯文（description_zh 等）在下一行，照常檢查。
const SUBPATH_LINE = /^\s*("subpath":\s*"|"[^"\s]*\/[^"]*":\s*\{\s*$)/;

export function isLineExempt(lineText, fileHeader = '') {
  if (fileHeader.includes(FILE_ESCAPE)) return true;
  if (SUBPATH_LINE.test(lineText)) return true;
  return lineText.includes(LINE_ESCAPE);
}

/**
 * 對單行找簡體字違規。
 * @returns {{line: number, chars: string[], text: string} | null}
 */
export function checkLine(lineText, lineNumber, fileHeader = '') {
  if (isLineExempt(lineText, fileHeader)) return null;
  const chars = findSimplified(lineText);
  return chars.length ? { line: lineNumber, chars, text: lineText } : null;
}

function fileHeaderOf(text) {
  return text.split('\n').slice(0, 10).join('\n');
}

/** 整檔掃描：回傳所有違規行。 */
export function scanFile(relPath) {
  const fullPath = path.join(ROOT, relPath);
  if (!existsSync(fullPath)) return [];
  const text = readFileSync(fullPath, 'utf8');
  const header = fileHeaderOf(text);
  const hits = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const hit = checkLine(lines[i], i + 1, header);
    if (hit) hits.push(hit);
  }
  return hits;
}

/** 解析 unified diff，取出新增行的「檔名／新檔行號／內容」。 */
export function parseAddedLines(diffText) {
  const added = [];
  let file = null;
  let newLine = 0;
  for (const raw of diffText.split('\n')) {
    if (raw.startsWith('+++ b/')) {
      file = raw.slice(6);
      continue;
    }
    if (raw.startsWith('@@')) {
      const m = /@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(raw);
      newLine = m ? Number(m[1]) : 0;
      continue;
    }
    if (raw.startsWith('\\')) continue; // "\ No newline at end of file"
    if (raw.startsWith('-')) continue; // 刪除行不影響新檔行號
    if (raw.startsWith('+')) {
      if (file && !file.endsWith('/dev/null')) added.push({ path: file, text: raw.slice(1), line: newLine });
      newLine++;
      continue;
    }
    newLine++; // 上下文行
  }
  return added;
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function matchExt(p) {
  return SCAN_EXTENSIONS.includes(path.extname(p).toLowerCase());
}

// 掃描範圍一律含未追蹤檔：新檔在入庫前就該合格，否則要等到 --full 才被抓到。
function listSources() {
  const files = [...git(['ls-files']).split('\n'), ...listUntracked()];
  return [...new Set(files)].filter((p) => p && !isSkippedPath(p) && matchExt(p));
}

function listUntracked() {
  return git(['ls-files', '--others', '--exclude-standard']).split('\n').filter((p) => p && !isSkippedPath(p) && matchExt(p));
}

// 目錄遞迴時要跳過的目錄名（用名字剪枝，避免走進 .git 與依賴叢林）
const PRUNE_DIR_NAMES = new Set(['.git', 'node_modules', 'dist', '.temp']);

function normalizeRel(p) {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

/** 遞迴收集目錄下的檔案（相對路徑，一律用 `/`）。 */
function walkDir(rel, out) {
  for (const entry of readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!PRUNE_DIR_NAMES.has(entry.name)) walkDir(child, out);
    } else if (entry.isFile()) {
      out.push(child);
    }
  }
}

/**
 * 把命令列給定的路徑展開成檔案清單：**目錄**會遞迴掃描。
 * 此前只吃檔案路徑，`--full docs/` 這種直覺寫法會直接 EISDIR 崩潰。
 */
export function expandTargets(paths) {
  const out = [];
  for (const raw of paths) {
    const rel = normalizeRel(raw);
    const full = path.join(ROOT, rel);
    if (!existsSync(full)) {
      console.error(`⚠️ 路徑不存在，已跳過：${rel}`);
      continue;
    }
    if (statSync(full).isDirectory()) walkDir(rel, out);
    else out.push(rel);
  }
  return [...new Set(out)].filter((p) => !isSkippedPath(p) && matchExt(p));
}

/** diff 模式：只檢查新增行。檔頭標記可能在本次未改動的前 10 行，需另從工作樹補讀。 */
function runDiffMode(ref) {
  const diffText = git(['diff', ref, '--unified=0', '--no-color']);
  const findings = [];
  const seenHeader = new Map();
  // 真的被逐行檢查過的檔案（決定「掃描 0 個檔案」的判定，見檔頭說明）
  const examined = new Set();

  for (const { path: p, text, line } of parseAddedLines(diffText)) {
    if (isSkippedPath(p)) continue;
    examined.add(p);
    let header = seenHeader.get(p);
    if (header === undefined) {
      // 檔頭標記可能位於本次未新增的前 10 行，需從工作樹補讀
      const full = existsSync(path.join(ROOT, p)) ? readFileSync(path.join(ROOT, p), 'utf8') : '';
      header = fileHeaderOf(full);
      seenHeader.set(p, header);
    }
    const hit = checkLine(text, line, header);
    if (hit) findings.push({ path: p, ...hit });
  }

  // 未追蹤檔整份都是新增內容，diff 看不到，必須另外掃
  for (const p of listUntracked()) {
    examined.add(p);
    for (const hit of scanFile(p)) findings.push({ path: p, ...hit });
  }
  return { findings, examined: [...examined] };
}

/**
 * commit 掃描的名額與解析。
 *
 * 名額固定 5 筆，但**淺 clone 拿不到這麼多筆時必須降級，而不是當機**：
 * CI 的 `actions/checkout` 是 `fetch-depth: 2`，那裡連 `HEAD~5` 都不存在，
 * 一旦把 `HEAD~5..HEAD` 這種寫法接進 `npm test`，git 會報 unknown revision
 * → execFileSync 直接丟出堆疊，門禁從「會擋」退化成「會炸」。
 * 所以這裡一律改用 `rev-list --max-count=N HEAD`（只依賴 HEAD 可達的提交），
 * 且呼叫端傳進來的 range 若解析不了，就降級到同樣的名額掃描並在 label 標明。
 */
const COMMIT_SCAN_LIMIT = 5;

export function resolveCommits(spec = 'auto') {
  const list = (args) => git(['rev-list', ...args]).trim().split('\n').filter(Boolean);
  if (spec === 'auto') {
    return { hashes: list([`--max-count=${COMMIT_SCAN_LIMIT}`, 'HEAD']), note: `最近 ${COMMIT_SCAN_LIMIT} 筆可達提交` };
  }
  try {
    return { hashes: list([spec]), note: spec };
  } catch {
    return {
      hashes: list([`--max-count=${COMMIT_SCAN_LIMIT}`, 'HEAD']),
      note: `${spec} 在此 repo 解析不了（淺歷史）→ 降級為最近 ${COMMIT_SCAN_LIMIT} 筆可達提交`,
    };
  }
}

/**
 * commit 訊息模式：掃 range 內每筆 commit 的 subject ＋ body。
 *
 * 為什麼也要管：commit message 同屬「本專案用的中文字」，而且 git log 是長期
 * 紀錄。本輪實測踩到——程式碼與 DEV_LOG 全綠之後，commit 訊息裡仍有兩個瑕疵：
 * 一個動詞的簡體寫法（掛）與「檢索」二字的簡體寫法，都是書寫層面的手誤。
 *
 * commit 訊息**沒有**豁免機制（歷史不應塗改），所以引用簡體字形時改用描述
 * 寫法（例如把簡體的「明確」寫成繁體再加註說明），不要把簡體字本身打進去。
 */
function runCommitsMode(range) {
  const { hashes, note } = resolveCommits(range);
  const findings = [];
  for (const h of hashes) {
    const short = h.slice(0, 7);
    const body = git(['log', '-1', '--format=%B', h]);
    body.split('\n').forEach((line, i) => {
      const hit = checkLine(line, i + 1, '');
      if (hit) findings.push({ path: `commit ${short}`, ...hit });
    });
  }
  return { findings, label: `commit 訊息（${note}，${hashes.length} 筆）`, scanned: hashes.length };
}

function parseArgv(argv) {
  const opts = { mode: 'diff', ref: 'HEAD', paths: [], codeOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--full') opts.mode = 'full';
    else if (a === '--commits') { opts.mode = 'commits'; opts.ref = argv[++i] ?? 'auto'; }
    else if (a === '--code') opts.codeOnly = true;
    else if (a === '--range') { opts.ref = argv[++i] ?? 'HEAD'; }
    else if (a === '--help' || a === '-h') opts.help = true;
    else opts.paths.push(a);
  }
  return opts;
}

function usage() {
  console.log(`用法：node scripts/check-traditional.js [選項] [路徑...]

  （無選項）        檢查相對 HEAD 的新增行 ＋ 未追蹤檔（預設）
  --range <ref>     檢查指定 git 範圍的新增行，例：--range HEAD~5..HEAD
  --full [路徑...]  整檔掃描（不給路徑＝所有原始碼與文件；路徑可為目錄，會遞迴）
  --commits <range> 掃 range 內每筆 commit 的訊息（歷史無豁免）；不給 range 時
                    預設掃「最近 ${COMMIT_SCAN_LIMIT} 筆可達提交」，淺歷史會自動降級
  --code            只限 core/ scripts/ web/ tests/（不含文件與資料檔）

指定了目標卻「掃描 0 個檔案」＝失敗（exit 1），因為那代表什麼都沒檢查（HANDOFF 陷阱 27）。
diff 模式在乾淨工作區掃到 0 檔不算失敗，但會印「無事可檢」而不是「未發現簡體字」。

豁免：行內 \`// ${LINE_ESCAPE}：原因\`；檔頭 \`// ${FILE_ESCAPE}\``);
}

/**
 * 統一的結果輸出。回傳 process exit code。
 *
 * 2026-10-15 第七輪 Q6=A 起，**掃描 0 個檔案不再與「通過」共用同一句話**：
 * 前者是「沒有內容被檢查」（假綠的來源），後者是「檢查了而且乾淨」。
 * @param {{allowEmptyScan?: boolean}} opts allowEmptyScan=true 表示「這個範圍本來就無事可檢」
 *        是合法的（diff 模式在乾淨工作區），此時 0 檔不算失敗但仍明確標示。
 */
export function printFindings(findings, modeLabel, scanned = 0, { allowEmptyScan = false } = {}) {
  // 2026-10-09 措辭更正：舊橫幅寫「偵測器：內建對照表（opencc 已啟用）」兩半互相矛盾，
  // 且讓人誤以為裝了 opencc 偵測就會全覆蓋——實測 findSimplified() 永遠只查內建表，
  // opencc 只參與 toTraditional() 的轉換端。分工講清楚，別再餵養那個錯誤結論。
  console.log(`🔍 [Traditional Guard] 偵測＝內建對照表（與 opencc 與否無關）｜轉換＝${usingOpenCC() ? 'opencc 已啟用' : 'opencc 未安裝，走內建表單字對照'}｜範圍：${modeLabel}`);

  if (findings.length === 0) {
    if (scanned === 0) {
      if (allowEmptyScan) {
        console.log('ℹ️ [Traditional Guard] 這個範圍沒有可檢查的內容（掃描 0 個檔案）——是「無事可檢」，不是「檢查通過」。');
        return 0;
      }
      console.error('❌ [Traditional Guard] 掃描 0 個檔案——沒有任何內容被檢查，不能算通過。');
      console.error(`   範圍：${modeLabel}`);
      console.error(`   可掃描副檔名：${SCAN_EXTENSIONS.join(' ')}`);
      console.error('   常見原因：路徑不存在／副檔名不在清單（例如把內容匯出成 .txt 再餵進來）／整個路徑被 isSkippedPath 排除。');
      console.error('   這條規則的由來見 HANDOFF 陷阱 27：門禁靜默跳過＝假綠。');
      return 1;
    }
    console.log(`✅ [Traditional Guard] 未發現簡體字，中文書寫皆為繁體（掃描 ${scanned} 個檔案）`);
    return 0;
  }

  const charCount = findings.reduce((n, f) => n + f.chars.length, 0);
  console.error(`❌ [Traditional Guard] ${findings.length} 行含 ${charCount} 個簡體字，請改用繁體中文（TW）：`);
  let lastPath = null;
  for (const f of findings) {
    if (f.path !== lastPath) {
      console.error(`\n  ── ${f.path}`);
      lastPath = f.path;
    }
    const preview = f.text.trim().slice(0, 72);
    console.error(`     L${f.line}  [${[...new Set(f.chars)].join(' ')}]  ${preview}`);
  }
  console.error(`\n   若該行的簡體字是刻意保留的資料（檢索關鍵字／測試 fixture），加行內標記：// ${LINE_ESCAPE}：原因`);
  return 1;
}

function main() {
  const opts = parseArgv(process.argv.slice(2));
  if (opts.help) {
    usage();
    return 0;
  }

  // 位置參數在 diff 模式過去會被默默忽略：`check-traditional.js foo.txt` 看起來在檢查
  // foo.txt，實際上只跑了「相對 HEAD 的新增行」——又是一種假綠。給了路徑就代表
  // 「請掃這些檔案」，因此升級為整檔掃描（等同 --full <paths>）。
  if (opts.mode === 'diff' && opts.paths.length) {
    console.log(`ℹ️ [Traditional Guard] 預設模式不吃位置參數，已把 ${opts.paths.length} 個路徑改以整檔掃描處理（等同 --full）。`);
    opts.mode = 'full';
  }

  let findings = [];
  let modeLabel = '';
  let scanned = 0;
  let allowEmptyScan = false;
  if (opts.mode === 'full') {
    let targets = opts.paths.length ? expandTargets(opts.paths) : listSources();
    if (opts.codeOnly) targets = targets.filter((p) => CODE_PATH.test(p));
    for (const p of targets) findings.push(...scanFile(p).map((h) => ({ path: p, ...h })));
    scanned = targets.length;
    modeLabel = `整檔掃描 ${targets.length} 個檔案${opts.codeOnly ? '（僅原始碼）' : ''}`;
  } else if (opts.mode === 'commits') {
    const r = runCommitsMode(opts.ref);
    findings = r.findings;
    scanned = r.scanned;
    modeLabel = r.label;
  } else {
    const r = runDiffMode(opts.ref);
    findings = r.findings;
    // --code 會濾掉文件：計數要跟著濾，否則「掃描 N 個檔案」會虛報（含沒被檢查的文件）。
    scanned = opts.codeOnly ? r.examined.filter((p) => CODE_PATH.test(p)).length : r.examined.length;
    // 乾淨工作區本來就沒有新增行可檢——不該判失敗，但也不能假裝「通過」（見檔頭說明）。
    allowEmptyScan = true;
    if (opts.codeOnly) findings = findings.filter((f) => CODE_PATH.test(f.path));
    modeLabel = `新增行（vs ${opts.ref}，含未追蹤檔全文）`;
  }
  return printFindings(findings, modeLabel, scanned, { allowEmptyScan });
}

// isDirect 守衛：讓 tests/ 能匯入 scanFile / checkLine / parseAddedLines 而不觸發掃描
const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) process.exit(main());
