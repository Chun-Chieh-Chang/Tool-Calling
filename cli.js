#!/usr/bin/env node

/**
 * Tool-Calling CLI
 * 命令列介面：add / list / search / remove / validate / health-check / index-subtools
 */

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { search, listAll, listByCategory, getById, extractQueryContext } from './core/search-engine.js';
import { scanMonorepo } from './scripts/scan-monorepo.js';
import { loadRegistry, saveRegistry, generateId, displayText } from './core/registry.js';
import { assessRegistryContract, useCaseIssueSeverity } from './core/registry-contract.js';
import { 
  installSkill, 
  listSkills, 
  isSkillCliAvailable,
  searchAllSkills
} from './core/skill-discovery.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ─── ANSI 顏色 ─────────────────────────────────────────────────────────────

const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  white: '\x1b[37m',
  bgBlue: '\x1b[44m',
  bgGreen: '\x1b[42m',
};

function header(text) {
  console.log(`\n${c.bgBlue}${c.white}${c.bold} ${text} ${c.reset}\n`);
}

function success(text) {
  console.log(`${c.green}✓${c.reset} ${text}`);
}

function info(text) {
  console.log(`${c.cyan}ℹ${c.reset} ${text}`);
}

function warn(text) {
  console.log(`${c.yellow}⚠${c.reset} ${text}`);
}

function error(text) {
  console.log(`${c.red}✗${c.reset} ${text}`);
}

// ─── 命令：list ─────────────────────────────────────────────────────────────

function cmdList() {
  header('工具註冊庫');
  const registry = loadRegistry();
  const byCategory = listByCategory(registry.tools);
  let total = 0;

  for (const [category, tools] of byCategory) {
    console.log(`${c.cyan}${c.bold}【${category}】${c.reset} (${tools.length})`);
    for (const tool of tools) {
      total++;
      const status = tool.status === 'active'
        ? `${c.green}●${c.reset}`
        : tool.status === 'deprecated'
          ? `${c.red}●${c.reset}`
          : `${c.yellow}●${c.reset}`;
      console.log(`  ${status} ${c.bold}${tool.name}${c.reset} ${c.dim}(${tool.id})${c.reset}`);
      const dList = displayText(tool, 'description');
      console.log(`    ${c.dim}${dList.slice(0, 70)}${dList.length > 70 ? '...' : ''}${c.reset}`);
      console.log(`    ${c.blue}${tool.url}${c.reset}`);
      console.log(`    ${c.magenta}觸發:${c.reset} ${tool.triggers.slice(0, 5).join(', ')}${tool.triggers.length > 5 ? '...' : ''}`);
      console.log();
    }
  }

  console.log(`${c.dim}─────────────────────────────────────────${c.reset}`);
  console.log(`${c.bold}共 ${total} 個工具${c.reset}，分佈於 ${byCategory.size} 個分類\n`);
}

// ─── 命令：search ─────────────────────────────────────────────────────────

async function cmdSearch(query, options = {}) {
  if (!query) {
    error('請提供搜尋查詢。用法: node cli.js search "我想做簡報" [--json]');
    process.exit(1);
  }

  let telemetryStats = {};
  try {
    // 只有 Node.js 環境能使用 telemetry
    const { getTelemetryStats } = await import('./core/telemetry.js');
    telemetryStats = getTelemetryStats();
  } catch (e) {}

  if (!options.json) {
    header(`搜尋: "${query}"`);
  }
  const registry = loadRegistry();

  // 走與 MCP / Web 相同的 core/ 融合引擎（agent 四維 + L2 + 可選 rerank）。
  // 原本這裡只用 L2（search()），是三端不一致的第三處——
  // 實測 Hit@1 L2 16.7% vs fusion 38.1%（含 rerank 73.8%）。
  const { retrieveWithRerank } = await import('./core/retrieval-fusion.js');
  const fused = await retrieveWithRerank(registry.tools, query, {
    topK: options.topK || 5,
    category: options.category,
    telemetryStats,
    // 三端對齊（2026-10-02）：rerank 預設「有 key 就啟用」（與 web/server.js 同語意，
    // 由 retrieval-fusion 內部判定；無 key 時自動略過、離線安全）。--no-rerank 可強制停用。
    rerank: options.noRerank ? false : undefined,
  });

  // 轉為既有輸出格式（tool / score / matchLevel / matchedKeywords）
  const { summarizeRepo } = await import('./core/adaptability.js');
  const byId = new Map(registry.tools.map((t) => [t.id, t]));
  const results = fused.results.map((x) => ({
    tool: byId.get(x.id) || { id: x.id, name: x.name, description: x.description || '', url: '' },
    score: x.score,
    matchLevel: x.matchLevel,
    matchedKeywords: x.reasons || [],
  }));

  if (options.json) {
    const payload = {
      query,
      decision: fused.decision,
      confidence: fused.confidence,
      rerank: fused.rerank || null,
      count: results.length,
      results: results.map(({ tool, score, matchLevel, matchedKeywords }) => ({
        id: tool.id,
        name: tool.name,
        category: tool.category,
        description: displayText(tool, 'description'),
        useCase: displayText(tool, 'useCase') || '',
        negativeConstraints: tool.negativeConstraints_zh || tool.negativeConstraints || [],
        url: tool.url || '',
        score,
        matchLevel,
        matchedKeywords,
        repo: summarizeRepo(tool),
      })),
    };
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  if (fused.decision === 'no-match') {
    warn('工具庫暫無高置信度對應工具，以下為最接近的候選：');
  }
  if (fused.rerank?.applied) {
    console.log(`${c.dim}（已套用 LLM rerank，耗時較長）${c.reset}`);
  }

  if (results.length === 0) {
    warn('未找到匹配的工具。');
    console.log(`${c.dim}提示: 嘗試更換關鍵字，或使用 'node cli.js list' 瀏覽所有工具${c.reset}\n`);
    return;
  }

  for (let i = 0; i < results.length; i++) {
    const { tool, score, matchLevel, matchedKeywords } = results[i];
    // 防禦性蓋帽：任何上游量尺疏漏都不該把信心度畫出量尺外
    const pct = Math.min(100, Math.round(score * 100));
    const bar = '█'.repeat(Math.round(pct / 5)).padEnd(20, '░');
    console.log(`${c.bold}#${i + 1}${c.reset} ${c.cyan}${tool.name}${c.reset} ${c.dim}(${tool.id})${c.reset}`);
    console.log(`   信心度: ${c.green}${bar}${c.reset} ${pct}%  [${matchLevel}]`);
    console.log(`   ${c.dim}${displayText(tool, 'description').slice(0, 80)}${c.reset}`);
    const useCaseText = displayText(tool, 'useCase');
    if (useCaseText) {
      console.log(`   ${c.yellow}⭐ 場景:${c.reset} ${useCaseText}`);
    }
    if (tool.negativeConstraints?.length) {
      console.log(`   ${c.red}🚫 禁用場景:${c.reset} ${tool.negativeConstraints.join('、')}`);
    }
    if (matchedKeywords && matchedKeywords.length > 0) {
      console.log(`   ${c.magenta}匹配:${c.reset} ${matchedKeywords.slice(0, 5).join(', ')}`);
    }
    const repo = summarizeRepo(tool);
    if (repo) {
      const tone = repo.caution ? c.yellow : c.dim;
      console.log(`   ${tone}📜 ${repo.licenseShort}｜🛠 ${repo.maintenanceShort}${c.reset}`);
    }
    console.log(`   ${c.blue}${tool.url}${c.reset}`);
    console.log();
  }
}

// ─── 命令：find-skill ───────────────────────────────────────────────────────

async function cmdFindSkill(query, options = {}) {
  if (!query) {
    error('請提供搜尋關鍵字。用法: node cli.js find-skill "pdf"');
    process.exit(1);
  }

  header(`🔍 搜尋 Skills: "${query}"`);

  // Check if skills CLI is available
  if (!isSkillCliAvailable()) {
    warn('npx skills CLI 暫時不可用');
    console.log(`${c.dim}提示: 建議直接訪問 https://skills.sh 搜尋 Skills${c.reset}\n`);
    console.log(`${c.cyan}或者手動執行:${c.reset}`);
    console.log(`  ${c.yellow}npx skills find "${query}"${c.reset}`);
    return;
  }

  // Use multi-source search
  const results = await searchAllSkills(query, options.limit || 10);

  if (results.length === 0) {
    warn(`找不到與 "${query}" 相關的 Skills`);
    console.log(`${c.dim}提示: 嘗試其他關鍵字或直接在 https://skills.sh 瀏覽${c.reset}\n`);
    return;
  }

  console.log(`\n找到 ${results.length} 個結果:\n`);
  results.forEach((skill, i) => {
    console.log(`${c.bold}#${i + 1} ${c.cyan}${skill.name}${c.reset}`);
    console.log(`   ID: ${skill.id}`);
    console.log(`   URL: ${c.blue}${skill.url}${c.reset}`);
    console.log(`   來源: ${skill.source}`);
    console.log(`   安裝數: ${skill.installs > 0 ? skill.installs.toLocaleString() : 'N/A'}`);
    console.log('');
  });

  console.log(`${c.dim}使用以下方式安裝:${c.reset}`);
  console.log(`  ${c.green}node cli.js install-skill ${results[0].id}${c.reset}`);
}

// ─── 命令：install-skill ────────────────────────────────────────────────────

function cmdInstallSkill(skillId, options = {}) {
  if (!skillId) {
    error('請提供要安裝的 Skill ID。用法: node cli.js install-skill owner/repo@skill-name');
    process.exit(1);
  }

  header(`📦 安裝 Skill: ${skillId}`);
  const result = installSkill(skillId, options);
  
  if (result.success) {
    success(result.message);
  } else {
    error(`安裝失敗: ${result.message}`);
    console.log(`${c.dim}提示: 檢查 Skill ID 是否正確，或稍後再試${c.reset}`);
  }
}

// ─── 命令：list-skills ──────────────────────────────────────────────────────

function cmdListSkills() {
  header('📋 已安裝的 Skills');
  const skills = listSkills();

  if (skills.length === 0) {
    info('目前沒有安裝任何 Skills');
    console.log(`${c.dim}使用 ${c.green}find-skill <關鍵字>${c.reset} ${c.dim}來發現新技能${c.reset}\n`);
    return;
  }

  console.log(`\n共 ${skills.length} 個已安裝 Skills:\n`);
  skills.forEach(s => {
    console.log(`  ${c.green}✓${c.reset} ${s}`);
  });
}

// ─── 語意編譯缺口提示（2026-11-01）────────────────────────────────────────
//
// 入庫 ≠ 已進入語意檢索。compile-wiki 產生的 intents 是 L3（語意）與 V5（知識圖譜）
// 的主要輸入；新工具若沒有 Tier 1 詞條，搜尋時只剩字面匹配（name／triggers），
// 使用者用「自己的語言」描述需求時找不到它。
//
// 2026-11-01 實測的問題：這個缺口是**隱形的**——沒有任何地方提示，
// 784 筆工具裡有 4 筆從未被編譯過，直到有人專門去查才發現。
// 讀不到詞條檔時不擾動使用者（回 false＝假定已編譯）。
function lacksCompiledEntry(id) {
  try {
    const p = join(dirname(fileURLToPath(import.meta.url)), 'registry', 'compiled-entries.json');
    if (!existsSync(p)) return false;
    const ce = JSON.parse(readFileSync(p, 'utf8'));
    return (ce.entries || {})[id]?.tier !== 1;
  } catch {
    return false;
  }
}

// ─── 命令：add ──────────────────────────────────────────────────────────────

async function cmdAdd(url, isBatch = false) {
  if (!url) {
    if (isBatch) throw new Error('請提供 GitHub URL');
    error('請提供 GitHub URL。用法: node cli.js add https://github.com/owner/repo');
    process.exit(1);
  }

  // 基本 URL 格式驗證 (支援 Monorepo 子目錄與單一檔案)
  const githubRegex = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)(?:\/(?:tree|blob)\/([^/]+)\/(.+))?\/?$/;
  const match = url.match(githubRegex);
  if (!match) {
    if (isBatch) throw new Error(`無效的 GitHub URL: ${url}`);
    error(`無效的 GitHub URL: ${url}`);
    console.log(`${c.dim}預期格式: https://github.com/owner/repo 或 https://github.com/owner/repo/tree/main/subpath${c.reset}`);
    process.exit(1);
  }

  const [, owner, repo, branch, subpath] = match;
  // 若有 subpath，ID 取 subpath 最後一段，否則取 repo
  const baseName = subpath ? subpath.split('/').pop() : repo;
  let id = generateId(baseName);
  const registry = loadRegistry();

  // 重複檢測
  if (registry.tools.some(t => t.url === url)) {
    warn(`工具已存在: ${id} (${url})`);
    return;
  }
  
  if (registry.tools.some(t => t.id === id)) {
    id = generateId(`${owner}-${baseName}`);
  }

  console.log(`${c.cyan}正在掃描 GitHub 倉庫: ${url}...${c.reset}`);
  
  try {
    // 動態載入 scanner 以避免啟動時的依賴負載
    const { scan } = await import('./scripts/scan-tool.js');
    const newTool = await scan(url, { silent: true });

    // 確保 ID 不重複
    if (registry.tools.some(t => t.id === newTool.id)) {
      newTool.id = `${newTool.id}-${owner}`;
    }

    // 即時取得該工具的 GitHub Stars（快照供下週 trending 算 delta，
    // stars 必須在 push 之前寫進 newTool——push 之後的存檔只發生一次，
    // 而語意補齊階段會重新 loadRegistry，事後再改 newTool 不會落盤）。
    const { attachStarsToTool } = await import('./core/stars.js');
    await attachStarsToTool(newTool, url);

    registry.tools.push(newTool);
    saveRegistry(registry);

    // 第二階段：補齊語意欄位（useCase／advantages／*_zh）。
    // 與 Web 的加入流程一致——scan 只能填機器可得的欄位，
    // 語意欄位需要讀 README 後由 LLM 產生。沒 key 就跳過（工具仍已加入）。
    // 用金鑰池判斷（而不是只看 AGNES_API_KEY）——
    // 否則使用者用 AGNES_API_KEYS 設多把金鑰時，這裡會誤判成「沒有 key」而跳過補齊。
    const { getKeyStatus: keyStatus } = await import('./core/llm-keys.js');
    if (keyStatus().configured) {
      try {
        console.log(`${c.dim}正在讀取 README 補齊語意欄位…${c.reset}`);
        const { enrichToolFromReadme } = await import('./core/tool-enricher.js');
        const patch = await enrichToolFromReadme(newTool);
        if (patch) {
          const fresh = loadRegistry();
          const t = fresh.tools.find(x => x.id === newTool.id);
          if (t) {
            for (const [k, v] of Object.entries(patch)) {
              if (k === 'useCase' && t.useCase === t.description) t[k] = v;
              else if (!t[k] || (Array.isArray(t[k]) && t[k].length === 0)) t[k] = v;
            }
            // 生命週期：補齊完成才升級為 active（與 Web／批次管線同一實作）
            const { activateIfComplete } = await import('./core/tool-lifecycle.js');
            const upgraded = activateIfComplete(t);
            saveRegistry(fresh);
            Object.assign(newTool, patch);
            if (upgraded) newTool.status = 'active';
            console.log(`  ${c.green}✓ 已補齊: ${Object.keys(patch).join(', ')}${c.reset}`);
            if (upgraded) console.log(`  ${c.green}✓ 狀態升級為 active${c.reset}`);
          }
        } else {
          console.log(`  ${c.yellow}⚠ README 資訊不足，語意欄位維持留白（不填推測內容）${c.reset}`);
        }
      } catch (err) {
        console.log(`  ${c.yellow}⚠ 語意欄位補齊失敗: ${err.message}${c.reset}`);
      }
    }

    success(`已新增工具: ${c.bold}${newTool.name}${c.reset} (${newTool.id})`);
    console.log(`  ${c.blue}${url}${c.reset}`);
    console.log(`  ${c.dim}描述: ${newTool.description.slice(0, 60)}${c.reset}`);
    console.log(`  ${c.dim}分類: ${newTool.category} | 語言: ${newTool.language}${c.reset}`);

    // 檢查是否缺少推薦/禁用場景與優勢說明
    const missingFields = [];
    if (!newTool.useCase) missingFields.push('useCase (推薦場景)');
    if (!newTool.negativeConstraints?.length) missingFields.push('negativeConstraints (禁用場景)');
    if (!newTool.advantages?.length) missingFields.push('advantages (優勢說明)');
    if (missingFields.length) {
      console.log(`  ${c.yellow}⚠ 缺少 ${missingFields.join(', ')}${c.reset}`);
      console.log(`  ${c.dim}建議執行 ${c.cyan}npm run enrich${c.dim} 以 AI 自動補完，或手動編輯 registry/tools.json${c.reset}`);
    }
    if (lacksCompiledEntry(newTool.id)) {
      console.log(`  ${c.yellow}⚠ 尚未語意編譯${c.reset} ${c.dim}（搜尋時只有字面匹配；執行 ${c.cyan}npm run compile:wiki${c.dim} 可補齊）${c.reset}`);
    }
    console.log();
  } catch (err) {
    error(`新增失敗: ${err.message}`);
    console.log(`${c.yellow}提示: 若因網路問題掃描失敗，您可以手動編輯 registry/tools.json 進行新增。${c.reset}\n`);
  }
}

// ─── 命令：remove ───────────────────────────────────────────────────────────

function cmdRemove(idOrUrl) {
  if (!idOrUrl) {
    error('請提供工具 ID 或 URL。用法: node cli.js remove ppt-master');
    process.exit(1);
  }

  const registry = loadRegistry();
  const idx = registry.tools.findIndex(
    t => t.id === idOrUrl || t.url === idOrUrl
  );

  if (idx === -1) {
    error(`未找到工具: ${idOrUrl}`);
    process.exit(1);
  }

  const removed = registry.tools.splice(idx, 1)[0];
  saveRegistry(registry);
  success(`已移除工具: ${c.bold}${removed.name}${c.reset} (${removed.id})`);
}

// ─── 命令：validate ─────────────────────────────────────────────────────────

function cmdValidate() {
  header('驗證 tools.json');

  const registry = loadRegistry();
  let errors = 0;
  let warnings = 0;

  // 基本結構
  if (!registry.version) { error('缺少 version 欄位'); errors++; }
  if (!registry.lastUpdated) { error('缺少 lastUpdated 欄位'); errors++; }
  if (!Array.isArray(registry.tools)) { error('tools 不是陣列'); errors++; return; }

  const ids = new Set();
  const urls = new Set();

  for (const tool of registry.tools) {
    // 必填欄位
    const required = ['id', 'name', 'url', 'description', 'category', 'language', 'triggers', 'status'];
    for (const field of required) {
      if (!tool[field]) {
        error(`工具 "${tool.id || tool.name || '?'}" 缺少必填欄位: ${field}`);
        errors++;
      }
    }

    // ID 唯一性
    if (ids.has(tool.id)) {
      error(`重複的工具 ID: ${tool.id}`);
      errors++;
    }
    ids.add(tool.id);

    // URL 唯一性
    if (urls.has(tool.url)) {
      warn(`重複的 URL: ${tool.url}`);
      warnings++;
    }
    urls.add(tool.url);

    // 觸發詞數量
    if (tool.triggers && tool.triggers.length < 2) {
      warn(`工具 "${tool.id}" 觸發詞不足 2 個，建議增加`);
      warnings++;
    }

    // 描述長度
    if (tool.description && tool.description.length < 15) {
      warn(`工具 "${tool.id}" 描述過短`);
      warnings++;
    }

    // 推薦場景 (useCase)
    // 級別由 registry-contract.useCaseIssueSeverity 統一決定（同一把尺）：
    // experimental 缺 useCase 是 trending 入庫的中間態 → warning；
    // active 缺 useCase 是真缺陷 → error。詳見該函式註解（2026-10-19 Pages 紅燈）。
    const useCaseSeverity = useCaseIssueSeverity(tool);
    if (useCaseSeverity === 'error') {
      error(`工具 "${tool.id}" 缺少推薦場景 (useCase)`);
      errors++;
    } else if (useCaseSeverity === 'warning') {
      warn(`工具 "${tool.id}" 缺少推薦場景 (useCase)，待 enrich 補齊`);
      warnings++;
    }

    // 禁用場景 (negativeConstraints)
    // 2026-10-04 降級 error→warn：與 registry-contract.js 對齊（09-27 佔位樣板
    // 清理後確立「誠實留空」原則，contract 層視為 warning penalty；兩層矛盾
    // 曾讓 validate 永久紅燈）。留空壓力改由 enrich 管線承擔（needsEnrich
    // 已認 negativeConstraints 為補齊目標）；紅燈只會激勵捏造（A 批攔 13 例）。
    if (!tool.negativeConstraints || !Array.isArray(tool.negativeConstraints) || tool.negativeConstraints.length === 0) {
      warn(`工具 "${tool.id}" 缺少禁用場景 (negativeConstraints)`);
      warnings++;
    }

    // 優勢標籤 (advantages)
    if (!tool.advantages || !Array.isArray(tool.advantages) || tool.advantages.length === 0) {
      warn(`工具 "${tool.id}" 缺少優勢標籤 (advantages)`);
      warnings++;
    }
  }

  console.log(`${c.dim}─────────────────────────────────────────${c.reset}`);
  if (errors === 0 && warnings === 0) {
    success(`所有 ${registry.tools.length} 個工具通過驗證 ✨`);
  }
  // 🔴 「N 個錯誤, M 個警告」摘要行必須無條件印出：cli-validate 與
  //    tier1-preservation 的守門測試靠解析這行驗證「結束碼與錯誤數一致」。
  //    全綠分支曾吞掉這行 → 2026-10-13 registry 首次 0/0 時 CI 紅燈
  //    （416 測中 3 筆失敗皆源於此，前兩個 commit 的綠色是 6 個警告僥倖撐的）。
  console.log(`${errors > 0 ? c.red : c.green}${errors} 個錯誤${c.reset}, ${warnings > 0 ? c.yellow : c.green}${warnings} 個警告${c.reset}`);
  const contract = assessRegistryContract(registry);
  const lowQualityPreview = contract.lowQualityTools.slice(0, 5);
  console.log();
  console.log(`${c.bold}Registry Contract v2${c.reset}`);
  console.log(`Average metadata quality: ${contract.averageQualityScore}/100`);
  console.log(`Contract issues: ${contract.errorCount} errors, ${contract.warningCount} warnings`);
  console.log(`Low quality tools: ${contract.lowQualityTools.length}`);
  for (const tool of lowQualityPreview) {
    console.log(`  - ${tool.id}: ${tool.qualityScore}/100 (${tool.grade}) [${tool.warnings.join(', ')}]`);
  }
  console.log();

  return errors === 0;
}

// ─── 命令：health-check ─────────────────────────────────────────────────────

async function cmdHealthCheck() {
  header('工具可用性健康檢查');

  const registry = loadRegistry();
  const tools = listAll(registry.tools);
  let healthy = 0;
  let failed = 0;

  for (const tool of tools) {
    try {
      const res = await fetch(tool.url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        success(`${tool.name} ${c.dim}(${tool.url})${c.reset}`);
        healthy++;
      } else {
        warn(`${tool.name} — HTTP ${res.status} ${c.dim}(${tool.url})${c.reset}`);
        failed++;
      }
    } catch (err) {
      error(`${tool.name} — ${err.message} ${c.dim}(${tool.url})${c.reset}`);
      failed++;
    }
  }

  console.log(`\n${c.dim}─────────────────────────────────────────${c.reset}`);
  console.log(`${c.green}${healthy} 健康${c.reset} / ${c.red}${failed} 異常${c.reset} / 共 ${tools.length} 個工具\n`);
}

// ─── 命令：info ─────────────────────────────────────────────────────────────

function cmdInfo(id) {
  if (!id) {
    error('請提供工具 ID。用法: node cli.js info playwright');
    process.exit(1);
  }

  const registry = loadRegistry();
  const tool = getById(registry.tools, id);
  if (!tool) {
    error(`未找到工具: ${id}`);
    process.exit(1);
  }

  header(tool.name);
  console.log(`  ${c.bold}ID:${c.reset}       ${tool.id}`);
  console.log(`  ${c.bold}URL:${c.reset}      ${c.blue}${tool.url}${c.reset}`);
  console.log(`  ${c.bold}描述:${c.reset}     ${displayText(tool, 'description')}`);
  console.log(`  ${c.bold}分類:${c.reset}     ${tool.category}`);
  console.log(`  ${c.bold}語言:${c.reset}     ${tool.language}`);
  console.log(`  ${c.bold}狀態:${c.reset}     ${tool.status}`);
  console.log(`  ${c.bold}觸發詞:${c.reset}   ${tool.triggers.join(', ')}`);
  const infoUseCase = displayText(tool, 'useCase');
  if (infoUseCase) {
    console.log(`  ${c.yellow}⭐ 場景:${c.reset}  ${infoUseCase}`);
  }
  if (tool.negativeConstraints?.length) {
    console.log(`  ${c.red}🚫 禁用場景:${c.reset} ${tool.negativeConstraints.join('、')}`);
  }
  const infoAdvantages = displayText(tool, 'advantages');
  if (infoAdvantages) {
    console.log(`  ${c.yellow}★ 優勢:${c.reset}   ${infoAdvantages}`);
  }
  if (tool.capabilities?.length) {
    console.log(`  ${c.bold}能力:${c.reset}     ${tool.capabilities.join(', ')}`);
  }
  if (tool.install) {
    console.log(`  ${c.bold}安裝:${c.reset}     ${tool.install.command} [${tool.install.method}]`);
  }
  if (tool.subTools?.length) {
    console.log(`  ${c.bold}子工具 (${tool.subTools.length}):${c.reset}`);
    for (const st of tool.subTools) {
      console.log(`    - ${c.cyan}${st.name}${c.reset}`);
      console.log(`      ${c.dim}${st.description.slice(0, 80)}${c.reset}`);
      console.log(`      ${c.dim}路徑: ${st.subpath}${c.reset}`);
    }
  }
  console.log(`  ${c.bold}加入時間:${c.reset} ${tool.addedAt}`);
  console.log();
}

// ─── 命令：explain（影片式四面向解說） ─────────────────────────────────────

async function cmdExplain(id) {
  if (!id) {
    error('請提供工具 ID。用法: node cli.js explain playwright');
    process.exit(1);
  }

  const registry = loadRegistry();
  const tool = getById(registry.tools, id);
  if (!tool) {
    error(`未找到工具: ${id}`);
    process.exit(1);
  }

  const { explainTool, formatExplainText } = await import('./core/explain.js');
  const ex = explainTool(tool, registry.tools);

  header(`🎬 工具解說：${ex.name}`);
  console.log(formatExplainText(ex));
  console.log(`\n  ${c.dim}完整原始欄位請用: node cli.js info ${ex.id}${c.reset}\n`);
}

// ─── 命令：index-subtools ───────────────────────────────────────────────────

function cmdIndexSubtools(id) {
  if (!id) {
    error('請提供工具 ID。用法: node cli.js index-subtools agent-skills');
    process.exit(1);
  }
  try {
    scanMonorepo(id);
  } catch (err) {
    error(`掃描失敗: ${err.message}`);
  }
}

// ─── 命令：batch-add ────────────────────────────────────────────────────────

async function cmdBatchAdd(filePath) {
  if (!filePath) {
    error('請提供 URL 列表檔案路徑。用法: node cli.js batch-add urls.txt');
    process.exit(1);
  }

  if (!existsSync(filePath)) {
    error(`檔案不存在: ${filePath}`);
    process.exit(1);
  }

  const content = readFileSync(filePath, 'utf-8');
  const rawUrls = content.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  
  // 去重
  const urls = [...new Set(rawUrls)];
  
  header(`批量新增 (${urls.length} 個 URL)`);

  const { resolve } = await import('./scripts/url-resolver.js');
  const { scan } = await import('./scripts/scan-tool.js');
  const registry = loadRegistry();

  let added = 0;
  let skipped = 0;
  let failed = 0;
  const results = [];

  for (const url of urls) {
    try {
      // Step 1: 解析 URL 類型
      const resolved = await resolve(url);
      
      if (resolved.action === 'add-as-is') {
        // Resource 類型 — 直接從 GitHub API 抓基本資訊
        const githubRegex = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)(?:\/(?:tree|blob)\/([^/]+)\/(.+))?\/?$/;
        const match = url.match(githubRegex);
        if (match) {
          const [, owner, repo] = match;
          const apiRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
            headers: { 'User-Agent': 'Tool-Calling-Scanner/1.0' }
          });
          if (apiRes.ok) {
            const data = await apiRes.json();
            const toolEntry = {
              id: generateId(repo),
              name: repo.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
              url,
              description: data.description || `${owner}/${repo} - 參考資料`,
              category: '學習資源',
              language: (data.language || 'markdown').toLowerCase(),
              triggers: [repo.toLowerCase(), ...((data.topics || []).slice(0, 5))],
              install: { method: 'none', command: url, repoUrl: `https://github.com/${owner}/${repo}` },
              capabilities: (data.topics || []).slice(0, 5),
              addedAt: new Date().toISOString(),
              status: 'active'
            };
            
            if (!registry.tools.some(t => t.url === url)) {
              registry.tools.push(toolEntry);
              console.log(`${c.green}✓ 已新增 (資源):${c.reset} ${toolEntry.name} — ${url}`);
              added++;
              results.push({ url, status: 'added', type: 'resource', name: toolEntry.name });
            } else {
              console.log(`${c.yellow}⊘ 已存在:${c.reset} ${url}`);
              skipped++;
              results.push({ url, status: 'skipped', type: 'resource' });
            }
          }
        }
        continue;
      }

      // Step 2: Tool / Monorepo — 走 scanner
      if (resolved.action === 'scan-and-add') {
        console.log(`${c.cyan}正在掃描:${c.reset} ${url}`);
        const newTool = await scan(url, { silent: true });
        
        if (!registry.tools.some(t => t.url === url)) {
          registry.tools.push(newTool);
          console.log(`${c.green}✓ 已新增:${c.reset} ${newTool.name} (${newTool.id}) — ${c.dim}${newTool.category}${c.reset}`);
          added++;
          results.push({ url, status: 'added', type: resolved.type, name: newTool.name, category: newTool.category });
        } else {
          console.log(`${c.yellow}⊘ 已存在:${c.reset} ${url}`);
          skipped++;
          results.push({ url, status: 'skipped', type: resolved.type });
        }
        continue;
      }

      // Step 3: Monorepo 拆解
      if (resolved.action === 'split' && resolved.subTools.length >= 2) {
        console.log(`${c.magenta}⬡ Monorepo 拆解:${c.reset} ${url} → ${resolved.subTools.length} 個子工具`);
        let subAdded = 0;
        
        for (const sub of resolved.subTools) {
          const subUrl = sub.url;
          
          if (registry.tools.some(t => t.url === subUrl)) {
            console.log(`  ${c.yellow}⊘ 已存在:${c.reset} ${sub.path}`);
            continue;
          }
          
          try {
            const subTool = await scan(subUrl, { silent: true });
            registry.tools.push(subTool);
            console.log(`  ${c.green}✓${c.reset} ${subTool.name} (${subTool.id}) — ${c.dim}${subTool.category}${c.reset}`);
            subAdded++;
            added++;
            results.push({ url: subUrl, status: 'added', type: 'monorepo-sub', parent: url, name: subTool.name, path: sub.path });
          } catch (err) {
            console.log(`  ${c.red}✗${c.reset} ${sub.path}: ${err.message}`);
            failed++;
          }
        }
        
        if (subAdded > 0) {
          console.log(`${c.cyan}  拆解完成: ${subAdded}/${resolved.subTools.length} 個子工具已加入${c.reset}\n`);
        }
        continue;
      }
    } catch (err) {
      console.log(`${c.red}✗ 失敗:${c.reset} ${url} — ${err.message}`);
      failed++;
      results.push({ url, status: 'failed', error: err.message });
    }
  }

  saveRegistry(registry);
  
  // 總結報告
  header(`批量新增完成`);
  console.log(`  ${c.green}新增: ${added}${c.reset} | ${c.yellow}跳過: ${skipped}${c.reset} | ${c.red}失敗: ${failed}${c.reset} | 總計: ${urls.length}`);
  
  if (results.length > 0) {
    console.log(`\n${c.dim}─ 詳細報告 ─${c.reset}`);
    results.forEach(r => {
      const icon = r.status === 'added' ? c.green : r.status === 'skipped' ? c.yellow : c.red;
      const extra = r.category ? ` — ${c.dim}${r.category}${c.reset}` : '';
      console.log(`  ${icon}${r.status === 'added' ? '✓' : r.status === 'skipped' ? '⊘' : '✗'}${c.reset} ${r.name || r.path || r.url}${extra}`);
    });
  }
}

// ─── 命令：install ──────────────────────────────────────────────────────────

async function cmdInstall(id) {
  if (!id) {
    error('請提供工具 ID。用法: node cli.js install <tool-id>');
    process.exit(1);
  }

  const registry = loadRegistry();
  const tool = getById(registry.tools, id);
  if (!tool) {
    error(`未找到工具: ${id}。請先使用 list 或 search 確認工具 ID。`);
    process.exit(1);
  }

  const { installTool } = await import('./core/installer.js');
  const tempDir = join(__dirname, '.temp');
  
  header(`動態安裝: ${tool.name}`);
  try {
    const targetPath = installTool(tool, tempDir);
    success(`工具原始碼已就緒: ${c.bold}${targetPath}${c.reset}`);
    console.log(`\n${c.yellow}提示: 您現在可以執行 'node cli.js invoke ${tool.id}' 在沙盒中安全執行。${c.reset}\n`);
  } catch (err) {
    error(err.message);
    process.exit(1);
  }
}

// ─── 命令：invoke ───────────────────────────────────────────────────────────

async function cmdInvoke(id, invokeArgs) {
  if (!id) {
    error('請提供工具 ID。用法: node cli.js invoke <tool-id> [args...]');
    process.exit(1);
  }

  const registry = loadRegistry();
  const tool = getById(registry.tools, id);
  if (!tool) {
    error(`未找到工具: ${id}。請先使用 list 或 search 確認工具 ID。`);
    process.exit(1);
  }

  const { installTool } = await import('./core/installer.js');
  const { invokeInSandbox } = await import('./core/sandbox.js');
  const { recordTrace } = await import('./core/telemetry.js');
  const tempDir = join(__dirname, '.temp');
  
  header(`沙盒安全調用: ${tool.name}`);
  let result = { exitCode: 1, duration: 0 };
  
  try {
    // 確保原始碼存在 (只會 clone 不會在主機裝依賴)
    const targetPath = installTool(tool, tempDir);
    
    // 進入 Sandbox
    result = invokeInSandbox(tool, targetPath, invokeArgs);
    
    // 記錄 Telemetry
    recordTrace(tool.id, invokeArgs, result.exitCode, result.duration, result.error);
    
    if (result.exitCode !== 0) {
      process.exit(result.exitCode);
    }
  } catch (err) {
    recordTrace(tool.id, invokeArgs, 1, result.duration, err.message);
    error(err.message);
    process.exit(1);
  }
}

// ─── 命令：cleanup ──────────────────────────────────────────────────────────

async function cmdCleanup(id) {
  const { cleanup } = await import('./core/cleanup.js');
  const tempDir = join(__dirname, '.temp');
  header('系統復歸與清理');
  try {
    cleanup(tempDir, id);
  } catch (err) {
    error(err.message);
  }
}

// ─── 幫助訊息 ───────────────────────────────────────────────────────────────

function showHelp() {
  console.log(`
${c.bgBlue}${c.white}${c.bold} Tool-Calling CLI ${c.reset}  ${c.dim}全自動工具調用效能外掛系統${c.reset}

${c.bold}用法:${c.reset}
  node cli.js <command> [args]

${c.bold}工具管理命令:${c.reset}
  ${c.cyan}list${c.reset}                    列出所有已註冊工具
  ${c.cyan}search${c.reset} <query> [-c category]  搜尋最適工具（支援自然語言與分類過濾）
  ${c.cyan}info${c.reset} <id>                查看工具詳細資訊（原始欄位）
  ${c.cyan}explain${c.reset} <id>              影片式四面向解說（定位／用法／限制／競品）
  ${c.cyan}add${c.reset} <github-url>         新增工具（自動解析類型：tool/resource/monorepo）
  ${c.cyan}batch-add${c.reset} <file>         從檔案批量新增
  ${c.cyan}remove${c.reset} <id|url>          移除工具
  ${c.cyan}validate${c.reset}                 驗證註冊庫格式
  ${c.cyan}health-check${c.reset}             檢查所有工具 URL

${c.bold}技能搜尋命令:${c.reset}  ${c.dim}// skills.sh 生態系${c.reset}
  ${c.cyan}find-skill${c.reset} <query> [-n limit]  搜尋 Agent Skills（支援多來源聚合）
  ${c.cyan}install-skill${c.reset} <id>             安裝 Agent Skill
  ${c.cyan}list-skills${c.reset}                   列出已安裝的 Skills

${c.bold}執行命令:${c.reset}
  ${c.cyan}install${c.reset} <id>             獲取工具原始碼到 .temp/ 臨時目錄
  ${c.cyan}invoke${c.reset} <id> [args...]      在 Docker 沙盒中安全執行工具
  ${c.cyan}cleanup${c.reset}                  移除所有臨時工具，復歸系統

${c.bold}分析命令:${c.reset}
  ${c.cyan}plan${c.reset} "<任務描述>"           多工具鏈自動規劃（走融合引擎）
  ${c.cyan}ingest${c.reset} <pdf|web|audio|video|book>  擷取管線規劃（素材 → 可用筆記）
  ${c.cyan}compare${c.reset} "<需求>"            相似工具競品選型對比
  ${c.cyan}interview${c.reset} "<需求>"           互動式需求釐清問答
  ${c.cyan}verify-environment${c.reset} <id>     沙盒環境預檢報告

${c.bold}觸發咒語:${c.reset}
  ${c.magenta}「啟動全自動工具調用模式」${c.reset} — AI Agent 自動識別 + 選擇 + 調用工具
`);
}

async function cmdPlan(taskDescription, opts = {}) {
  const agentSteps = Array.isArray(opts.steps) ? opts.steps : [];
  if (!taskDescription && agentSteps.length === 0) {
    error('請提供任務描述。用法: node cli.js plan "<長任務描述>" [--steps="步驟一|步驟二"] [--json]');
    process.exit(1);
  }

  const registry = loadRegistry();

  // 人工驗證配方庫（Batch 3b）：命中即採用——人類核對過的資料流契約
  // 優先於啟發式拆解；未命中才走 planToolSet 自動規劃（配方庫不存在或
  // 格式壞時 loadRecipes 回 null，行為與未上線前完全一致）。
  // agent 自行拆步時不比對配方：配方是整段任務的固定拆法，會蓋掉 agent 的拆步。
  const { loadRecipes, matchRecipe } = await import('./core/recipes.js');
  const recipes = agentSteps.length ? null : loadRecipes();
  const recipe = recipes ? matchRecipe(taskDescription, recipes) : null;
  if (!opts.json) header('🤖 多工具鏈自動規劃 (Tool Chain Planner)');
  if (recipe && opts.json) {
    console.log(JSON.stringify({ task: taskDescription, source: 'recipe-library', recipe }, null, 2));
    return;
  }
  if (recipe) {
    console.log(`${c.cyan}${c.bold}原始長任務:${c.reset} ${taskDescription}\n`);
    console.log(`${c.green}${c.bold}📐 命中人工驗證配方:${c.reset} ${c.bold}${recipe.name}${c.reset} ${c.dim}(${recipe.id}｜validated ${recipe.validatedAt})${c.reset}\n`);
    const { deriveVerification } = await import('./core/verification.js');
    recipe.steps.forEach((s) => {
      const tool = registry.tools.find((t) => t.id === s.toolId);
      console.log(`  ${c.bold}【步驟 ${s.order}】${c.reset} ${c.cyan}${s.action}${c.reset}`);
      console.log(`    ⭐ 工具: ${c.green}${c.bold}${tool ? tool.name : s.toolId}${c.reset} ${c.dim}(${s.toolId})${c.reset}`);
      if (s.input) console.log(`    📥 輸入: ${s.input}`);
      if (s.output) console.log(`    📤 輸出: ${s.output}`);
      const verify = deriveVerification({
        action: s.action,
        inputFormat: s.input,
        outputFormat: s.output,
        recommendedTool: { id: s.toolId },
      }, registry.tools);
      console.log(`    ${c.magenta}✅ 驗證方法: ${c.reset}${verify.method}`);
      console.log(`    ${c.magenta}   通過條件: ${c.reset}${verify.passCriteria}`);
      console.log(`    ${c.red}   反向檢查: ${c.reset}${verify.negativeCheck}`);
      console.log(`    ${c.dim}   agent 要做: ${verify.concretize}${c.reset}`);
    });
    console.log(`\n  ${c.magenta}🔗 資料流: ${recipe.dataFlow}${c.reset}`);
    console.log(`  ${c.dim}驗證方式: ${recipe.validatedHow}${c.reset}\n`);
    return;
  }

  // 改走融合引擎版（core/tool-chain.js 的 planToolSet）。
  // 原本直接用 planToolChain（L2 詞彙引擎），落後主檢索很多——
  // 實例：「抓取網頁資料然後做成簡報」第二步從 officecli 改選 codex-ppt-skill。
  // 三端（CLI／MCP／Web）必須用同一條路徑，否則引擎改善無法反映到 CLI。
  const { planToolSet } = await import('./core/tool-chain.js');
  const { attachVerification } = await import('./core/verification.js');
  const plan = attachVerification(
    planToolSet(registry.tools, taskDescription, { steps: agentSteps }), registry.tools
  );

  if (opts.json) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  console.log(`${c.cyan}${c.bold}原始長任務:${c.reset} ${plan.task}`);
  console.log(`${c.dim}拆步來源: ${plan.decomposedBy === 'agent' ? 'agent 提供' : '系統啟發式（建議由 agent 拆步後以 --steps 重跑）'}${c.reset}\n`);
  console.log(`${c.yellow}${c.bold}🗺️ 執行流程圖:${c.reset}`);
  console.log(`  ${c.green}${plan.asciiPipeline}${c.reset}\n`);

  console.log(`${c.blue}${c.bold}📋 步驟詳細指引:${c.reset}`);
  plan.steps.forEach(s => {
    console.log(`\n  ${c.bold}【步驟 ${s.stepIndex}】${c.reset} ${c.cyan}${s.action}${c.reset}`);
    if (s.recommendedTool) {
      console.log(`    ⭐ 首選工具: ${c.green}${c.bold}${s.recommendedTool.name}${c.reset} (${s.recommendedTool.id}) — ${c.dim}${s.recommendedTool.category}${c.reset}`);
      console.log(`    📥 輸入格式: ${s.inputFormat}`);
      console.log(`    📤 輸出格式: ${s.outputFormat}`);
      if (s.recommendedTool.install && s.recommendedTool.install.command) {
        console.log(`    💻 安裝/調用: ${c.dim}${s.recommendedTool.install.command}${c.reset}`);
      }
    } else {
      console.log(`    ⚠️ 尚無完全符合之工具`);
    }
    if (s.alternatives && s.alternatives.length > 0) {
      console.log(`    💡 備選工具: ${s.alternatives.map(a => `${a.name} (${a.id})`).join(', ')}`);
    }
    if (typeof s.confidence === 'number') {
      const pct = Math.round(s.confidence * 100);
      const flag = s.registryGap
        ? `${c.red}⚠ 工具庫無可靠對應${c.reset}`
        : (s.lowConfidence ? `${c.yellow}⚠ 信心偏低，請比對候選${c.reset}` : `${c.green}可採用${c.reset}`);
      console.log(`    📶 信心度: ${pct}%（${s.decision}）— ${flag}`);
    }
    if (s.needsAdaptation && Array.isArray(s.candidates)) {
      console.log(`    ${c.yellow}🔧 非現成可用，候選可改造性:${c.reset}`);
      s.candidates.forEach((cand) => {
        const a = cand.adaptation;
        const tag = !a ? '' : a.verdict === 'adaptable' ? `${c.green}授權允許改造${c.reset}`
          : a.verdict === 'reference-only' ? `${c.yellow}僅可參考思路${c.reset}` : `${c.yellow}授權待確認${c.reset}`;
        console.log(`       • ${cand.name} (${cand.id}) ${tag}`);
        if (cand.whenNotToUse) console.log(`         ${c.dim}不適用：${cand.whenNotToUse}${c.reset}`);
        if (a) console.log(`         ${c.dim}授權：${a.license.obligation}｜維護：${a.maintenance.label}${c.reset}`);
      });
    }
    if (s.needsDecomposition) {
      console.log(`    ${c.yellow}✂ 混有多個關注點，建議拆為: ${s.suggestedSubSteps.join(' ｜ ')}${c.reset}`);
    }
    (s.constraintHits || []).forEach((h) => console.log(`    ${c.red}⚠ 禁用場景可能衝突: ${h}${c.reset}`));
    if (s.verify) {
      console.log(`    ${c.magenta}✅ 驗證方法: ${c.reset}${s.verify.method}`);
      console.log(`    ${c.magenta}   檢查: ${c.reset}${s.verify.check}`);
      console.log(`    ${c.magenta}   通過條件: ${c.reset}${s.verify.passCriteria}`);
      console.log(`    ${c.red}   反向檢查: ${c.reset}${s.verify.negativeCheck}`);
      console.log(`    ${c.dim}   agent 要做: ${s.verify.concretize}${c.reset}`);
    }
  });

  (plan.crossStepIssues || []).forEach((i) => console.log(`\n${c.yellow}⚠ 跨步檢查: ${i.advice}${c.reset}`));
  if (Array.isArray(plan.agentChecklist) && plan.agentChecklist.length) {
    console.log(`\n${c.blue}${c.bold}🧭 Agent 待辦:${c.reset}`);
    plan.agentChecklist.forEach((item, i) => console.log(`  ${i + 1}. ${item}`));
  }

  console.log(`\n${c.dim}─────────────────────────────────────────${c.reset}`);
  console.log(`${c.green}✓ ${plan.summary}${c.reset}`);
  console.log(`${c.dim}  雙軌模式: 每個開發步驟皆附驗證設計（dev+verify paired）${c.reset}\n`);
}

function cmdCompare(query) {
  if (!query) {
    error('請提供比較需求。用法: node cli.js compare "<需求描述>"');
    process.exit(1);
  }

  header(`📊 相似工具競品選型對比報告: "${query}"`);
  const registry = loadRegistry();
  const context = extractQueryContext(query);

  console.log(`${c.cyan}${c.bold}Parsed Intent:${c.reset} 語言偏好: ${context.targetLang || '未指定'} | 下游場景: ${context.scenarios.join(', ') || '通用'} | 特性需求: ${context.features.join(', ') || '無'}\n`);

  const results = search(registry.tools, query, { topK: 5 });

  if (results.length === 0) {
    warn('未找到相符工具');
    return;
  }

  console.log(`${c.yellow}${c.bold}🏆 競品工具五維度比對矩陣 (Disambiguation Matrix):${c.reset}\n`);

  results.forEach((res, idx) => {
    const t = res.tool;
    const isBest = idx === 0;
    const prefix = isBest ? `${c.green}${c.bold}🥇 [首選最佳匹配]${c.reset}` : `${c.blue}🥈 [候選競品 #${idx + 1}]${c.reset}`;
    // 防禦性蓋帽：同 cmdSearch，避免上游量尺疏漏把 Match Score 畫出量尺外
    const pct = Math.min(100, Math.round(res.score * 100));
    console.log(`${prefix} ${c.bold}${t.name}${c.reset} (${t.id}) — ${c.dim}${t.category}${c.reset} | Match Score: ${c.bold}${pct}%${c.reset}`);
    console.log(`   🌐 專案網址: ${t.url}`);
    console.log(`   💻 程式語言: ${t.language || 'Unspecified'} | ⭐ Stars: ${t.stars || 'N/A'}`);
    console.log(`   🎯 推薦場景: ${t.useCase || t.description}`);
    if (t.advantages && t.advantages.length > 0) {
      console.log(`   ✨ 技術優勢: ${t.advantages.join('; ')}`);
    }
    if (t.negativeConstraints && t.negativeConstraints.length > 0) {
      console.log(`   🚫 禁用限制: ${c.red}${t.negativeConstraints.join('; ')}${c.reset}`);
    }
    if (res.disambiguationReasons && res.disambiguationReasons.length > 0) {
      console.log(`   🔍 競品適配特徵: ${c.cyan}${res.disambiguationReasons.join(' | ')}${c.reset}`);
    }
    console.log('');
  });
}

/**
 * 擷取管線規劃（LLM Wiki 的 Capture 層）
 *
 * 與 MCP plan_ingestion、Web /api/ingest 共用 core/ingestion.js。
 * 藍圖第 3 頁警告的「輸入瓶頸」就是這一層。
 */
async function cmdIngest(source) {
  const { listIngestionSources, planIngestion } = await import('./core/ingestion.js');
  if (!source) {
    header('📥 擷取管線規劃 (Ingestion Planner)');
    console.log('用法: node cli.js ingest <pdf|web|audio|video|book>\n');
    console.log('可用素材來源：');
    for (const s of listIngestionSources()) {
      console.log(`  ${c.green}${s.key.padEnd(6)}${c.reset} ${s.label} — ${c.dim}${s.hint}${c.reset}`);
    }
    console.log();
    return;
  }

  const registry = loadRegistry();
  const plan = planIngestion(registry.tools, source);
  if (!plan) {
    error(`不支援的素材來源：${source}`);
    console.log(`可用：${listIngestionSources().map((s) => s.key).join(' / ')}`);
    process.exit(1);
  }

  header('📥 擷取管線規劃 (Ingestion Planner)');
  console.log(`${c.cyan}${c.bold}素材來源:${c.reset} ${plan.label} — ${c.dim}${plan.hint}${c.reset}\n`);
  console.log(`${c.yellow}${c.bold}🗺️ 執行流程圖:${c.reset}`);
  console.log(`  ${c.green}${plan.asciiPipeline}${c.reset}\n`);

  console.log(`${c.blue}${c.bold}📋 步驟詳細指引:${c.reset}`);
  plan.stages.forEach((s) => {
    console.log(`\n  ${c.bold}【步驟 ${s.stepIndex}】${c.reset} ${c.cyan}${s.label}${c.reset}`);
    if (s.recommendedTool) {
      console.log(`    ⭐ 首選工具: ${c.green}${c.bold}${s.recommendedTool.name}${c.reset} (${s.recommendedTool.id}) — ${c.dim}${s.recommendedTool.category}${c.reset}`);
      if (s.recommendedTool.install?.command) {
        console.log(`    💻 安裝: ${s.recommendedTool.install.command}`);
      }
      if (s.alternatives?.length) {
        console.log(`    🔄 備選: ${s.alternatives.map((a) => a.id).join(', ')}`);
      }
    } else {
      console.log(`    ${c.yellow}⚠ ${s.warning}${c.reset}`);
    }
  });
  console.log(`\n${plan.summary}\n`);
}

/**
 * 互動式需求收斂（Requirement Clarifier）
 *
 * 與 MCP clarify_requirement、Web /api/clarify 共用 core/clarifier.js。
 *
 * 舊版是 core/interactive-approximator.js，題目**寫死的爬蟲三題**
 * （語言／爬蟲情境／是否防爬），對非爬蟲需求完全沒用；已於 2026-09-20 移除。
 * 新版改成：
 *   - 題目由候選集的實際差異動態產生（哪個維度 entropy 最高就問哪個）
 *   - 只在系統不確定時才提問（承襲 no-match 棄權的誠實原則）
 *   - 每次回答後重新檢索，逐步收斂
 */
async function cmdInterview(query) {
  if (!query) {
    error('請提供需求。用法: node cli.js interview "<需求>"');
    process.exit(1);
  }

  header('🎯 需求收斂追問 (Requirement Clarifier)');
  const registry = loadRegistry();
  const tools = registry.tools;
  const { retrieve } = await import('./core/retrieval-fusion.js');
  const { planClarification, applyAnswer, ANY_VALUE } = await import('./core/clarifier.js');
  const readline = await import('node:readline');

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((resolve) => rl.question(q, resolve));

  const answers = {};
  let finalCandidates = [];
  let finalNote = '';

  console.log(`${c.cyan}${c.bold}原始需求:${c.reset} ${query}`);
  console.log(`${c.dim}（最多問 3 題，或直接按 Enter 選「都可以」跳過）${c.reset}\n`);

  for (let round = 1; round <= 3; round++) {
    // 把已回答的維度併進查詢，讓檢索本身也吃到約束
    const suffix = Object.values(answers).filter((v) => v && v !== ANY_VALUE).join(' ');
    const effective = suffix ? `${query} ${suffix}` : query;
    const r = retrieve(tools, effective, { topK: 5 });

    let cands = r.results;
    for (const [dim, val] of Object.entries(answers)) {
      cands = applyAnswer(cands, tools, dim, val).candidates;
    }
    finalCandidates = cands;

    const confident = r.decision === 'adopt' && (r.confidence ?? 0) >= 0.35;
    const plan = planClarification(cands, tools, { asked: Object.keys(answers), decision: r.decision });

    if (confident || !plan.shouldAsk) {
      finalNote = confident
        ? `已達高置信度（${(r.confidence * 100).toFixed(0)}%），不再追問`
        : plan.reason;
      break;
    }

    const q = plan.question;
    // 注意：clarifier 回傳的欄位叫 question，不是 prompt（MCP 端有做映射，這裡別搞混）
    console.log(`${c.yellow}${c.bold}Q${round}. ${q.question || q.prompt}${c.reset}`);
    console.log(`    ${c.dim}${plan.reason}${c.reset}`);
    console.log(`    選項：${q.options.map((o) => (o.value === ANY_VALUE ? '都可以（跳過）' : o.value)).join('  /  ')}`);
    const raw = (await ask(`    ${c.cyan}你的選擇：${c.reset}`)).trim();

    const matched = q.options.find((o) => o.value === raw);
    answers[q.key] = matched ? matched.value : (raw || ANY_VALUE);
    console.log('');
  }

  rl.close();

  console.log(`${c.dim}${finalNote || '已用完追問次數'}${c.reset}\n`);
  console.log(`${c.blue}${c.bold}收斂結果:${c.reset}`);
  finalCandidates.slice(0, 5).forEach((x, i) => {
    const t = tools.find((tt) => tt.id === x.id);
    console.log(`  ${i + 1}. ${c.green}${t?.name || x.id}${c.reset} (${x.id}) — ${c.dim}${t?.category || ''}${c.reset}`);
    if (t?.useCase_zh || t?.useCase) console.log(`     ${String(t.useCase_zh || t.useCase).slice(0, 80)}`);
  });
  console.log();
}

// ─── 主程式 ─────────────────────────────────────────────────────────────────

async function main() {
  const [,, command, ...args] = process.argv;

  switch (command) {
    case 'list':
      cmdList();
      break;
    case 'plan': {
      // --steps="步驟一|步驟二"：agent 已拆好的步驟（建議做法）；--json：機器可讀輸出
      const stepsArg = args.find((a) => a.startsWith('--steps='));
      const steps = stepsArg ? stepsArg.slice('--steps='.length).split('|').map((s) => s.trim()).filter(Boolean) : [];
      const json = args.includes('--json');
      const text = args.filter((a) => !a.startsWith('--steps=') && a !== '--json').join(' ');
      await cmdPlan(text, { steps, json });
      break;
    }
    case 'ingest':
      await cmdIngest(args[0]);
      break;
    case 'search': {
      const searchArgs = [];
      let searchCat = undefined;
      let searchDeep = false;
      let searchNoRerank = false;
      let searchJson = false;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '-c' || args[i] === '--category') {
          searchCat = args[i + 1];
          i++;
        } else if (args[i] === '--deep') {
          // 保留相容：等價於新預設行為（有 key 就啟用 rerank）
          searchDeep = true;
        } else if (args[i] === '--no-rerank') {
          // 停用 LLM rerank（預設：有 key 就啟用，與 web / MCP 端一致）
          searchNoRerank = true;
        } else if (args[i] === '--json') {
          searchJson = true;
        } else {
          searchArgs.push(args[i]);
        }
      }
      await cmdSearch(searchArgs.join(' '), { category: searchCat, deep: searchDeep, noRerank: searchNoRerank, json: searchJson });
      break;
    }
    case 'info':
      cmdInfo(args[0]);
      break;
    case 'explain':
      await cmdExplain(args[0]);
      break;
    case 'install':
      await cmdInstall(args[0]);
      break;
    case 'invoke':
      await cmdInvoke(args[0], args.slice(1));
      break;
    case 'export-dataset': {
      const registry = loadRegistry();
      const { exportDataset } = await import('./scripts/export-dataset.js');
      exportDataset(registry.tools, args[0] || 'dataset.jsonl');
      break;
    }
    case 'cleanup':
      await cmdCleanup(args[0]);
      break;
    case 'add':
      await cmdAdd(args[0]);
      break;
    case 'batch-add':
      await cmdBatchAdd(args[0]);
      break;
    case 'remove':
      cmdRemove(args[0]);
      break;
    case 'index-subtools':
      cmdIndexSubtools(args[0]);
      break;
    case 'validate':
      // 誠實出口：驗證有錯就以非零碼退出。此前忽略回傳值，永遠 exit 0，
      // 紅燈看起來像綠燈（見 HANDOFF「守門機制必須能失敗才算數」）。
      process.exitCode = cmdValidate() ? 0 : 1;
      break;
    case 'discover-trending': {
      const { discoverTrendingTools } = await import('./scripts/trending-weekly.js');
      await discoverTrendingTools();
      break;
    }
    case 'verify-environment': {
      const toolId = args[0];
      if (!toolId) {
        error('請提供工具 ID。用法: node cli.js verify-environment <tool-id>');
        process.exit(1);
      }
      const registry = loadRegistry();
      const tool = getById(registry.tools, toolId);
      if (!tool) {
        error(`找不到工具: ${toolId}`);
        process.exit(1);
      }
      const { verifyToolEnvironment } = await import('./core/sandbox-validator.js');
      const report = verifyToolEnvironment(tool);
      header(`🛡️ 沙盒環境預檢報告: ${tool.name}`);
      console.log(`  工具 ID: ${c.cyan}${report.toolId}${c.reset}`);
      console.log(`  安裝方式: ${c.yellow}${report.installMethod}${c.reset}`);
      console.log(`  調用指令: ${c.dim}${report.command}${c.reset}\n`);
      if (report.isEnvironmentReady) {
        success('相依執行環境已準備就緒，可順暢安裝與調用！✨');
      } else {
        warn('環境未完全就緒:');
        report.issues.forEach(iss => console.log(`  - ${c.red}${iss}${c.reset}`));
      }
      break;
    }
    case 'compare':
      cmdCompare(args.join(' '));
      break;
    case 'interview':
      await cmdInterview(args.join(' '));
      break;
    case 'health-check':
      await cmdHealthCheck();
      break;
    
    // ─── 技能相關命令 ───────────────────────────────────────────────────
    case 'find-skill': {
      const query = args.find(a => !a.startsWith('-')) || '';
      const limitMatch = args.find(a => a === '-n' || a === '--limit');
      let limit = 10;
      if (limitMatch) {
        const idx = args.indexOf(limitMatch);
        limit = parseInt(args[idx + 1]) || 10;
      }
      await cmdFindSkill(query, { limit });
      break;
    }
    case 'install-skill': {
      const skillId = args[0];
      const globalFlag = args.includes('-g') || args.includes('--global');
      const agentArg = args.find(a => a === '-a' || a === '--agent');
      let agent = null;
      if (agentArg) {
        const idx = args.indexOf(agentArg);
        agent = args[idx + 1];
      }
      cmdInstallSkill(skillId, { global: globalFlag, agent });
      break;
    }
    case 'list-skills':
      cmdListSkills();
      break;
    
    case 'help':
    case '--help':
    case '-h':
      showHelp();
      break;
    default:
      if (!command) {
        showHelp();
      } else {
        error(`未知命令: ${command}`);
        showHelp();
      }
  }
}

main().catch(err => {
  error(`執行錯誤: ${err.message}`);
  process.exit(1);
});
