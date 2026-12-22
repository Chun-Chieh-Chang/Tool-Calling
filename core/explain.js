/**
 * core/explain.js — 工具解說層（影片式四面向）
 *
 * 為什麼獨立一支
 * ──────────────────
 * `cli.js info` 與 `mcp-server.js get_tool_detail` 原本直接回傳 registry 的原始
 * 欄位（description / useCase / advantages ...）。欄位齊全，但對「這個工具到底
 * 能做什麼、該怎麼用、什麼時候不要用」沒有連貫的解說——正是與工具盤點影片的
 * 落差：影片把每個專案講成一段有結構的話，而不是丟出一堆.metadata。
 *
 * 本模組把原始欄位組裝成固定的四面向（與使用者選定的解說重點一致）：
 *   1. 定位與痛點：一句話定位 + 它解決什麼問題
 *   2. 安裝與用法：安裝指令 + 觸發詞 + 能力 + 本系統的通用調用指令
 *   3. 適用與限制：advantages + negativeConstraints
 *   4. 競品比較：同分類、按星數排序的相近工具（最多三筆）
 *
 * 設計守則
 * ────────
 * - 純函式、零 I/O：CLI / MCP / Web 三端共用，瀏覽器可直接 import。只 import 同樣
 *   零 import 的純函式模組（adaptability.js），scripts/browser-module-graph.js 會遞迴複製到 dist。
 * - 授權與維護（2026-12-22）：放在「適用與限制」——它們回答的正是「能不能這樣用」。
 *   無 repoMeta 時為 null，不編造。競品只列可推薦的工具（排除 deprecated／archived），
 *   與檢索入口的過濾一致。
 * - 顯示層優先繁中譯文（*_zh），但不覆寫原文欄位——原文同時是檢索索引與
 *   rerank 提示內容（見 core/registry.js displayText 的註解）。
 * - 不編造：registry 沒有 input/output 契約欄位，就不假裝有；改以 capabilities
 *   與 useCase 如實描述，詳細 I/O 契約由 plan 的步驟提供。
 */

import { summarizeRepo } from './adaptability.js';

const NON_RECOMMENDABLE = new Set(['deprecated', 'archived']);

/** 取出顯示用文字或陣列：優先繁中譯文，缺漏回退原文。 */
function pickLocalized(tool, field) {
  if (!tool) return undefined;
  const zh = tool[`${field}_zh`];
  const raw = tool[field];
  // 譯文優先，且不被原文形態綁住：registry 中 advantages_zh 同時存在
  // 「字串」與「陣列」兩種形態，若先判斷原文是陣列就回退，會讓譯文是
  // 字串的工具（如 ppt-master）顯示成英文原文，解說品質不一致。
  if (typeof zh === 'string' && zh.trim()) return zh;
  if (Array.isArray(zh) && zh.length > 0) return zh;
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return raw;
  return undefined;
}

/** 把單字串或陣列正規化為字串陣列（過濾空值）。 */
function asList(value) {
  if (Array.isArray(value)) return value.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim());
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  return [];
}

/** 安全轉字串：null / 非字串一律空字串。 */
function text(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * 產生一支工具的影片式解說。
 *
 * @param {object} tool - registry/tools.json 中的單一工具
 * @param {object[]} [allTools] - 完整工具庫；提供時才做競品比較
 * @param {{now?: number}} [options] - now：維護狀態的基準時間（測試注入）
 * @returns {object|null} 四面向解說物件；tool 無效時回 null
 */
export function explainTool(tool, allTools = [], options = {}) {
  if (!tool || typeof tool !== 'object' || !tool.id) return null;

  const install = tool.install && typeof tool.install === 'object' ? tool.install : {};
  const peers = (Array.isArray(allTools) ? allTools : [])
    .filter((t) => t && t.id !== tool.id && t.category === tool.category && !NON_RECOMMENDABLE.has(t.status))
    .sort((a, b) => (b.stars || 0) - (a.stars || 0))
    .slice(0, 3)
    .map((p) => ({
      id: p.id,
      name: p.name,
      oneLiner: text(pickLocalized(p, 'description')).slice(0, 120),
      stars: p.stars || 0,
    }));

  return {
    id: tool.id,
    name: tool.name,
    url: text(tool.url),
    category: text(tool.category),
    language: text(tool.language),
    stars: tool.stars || 0,
    status: text(tool.status),
    // 面向一：定位與痛點
    positioning: {
      oneLiner: text(pickLocalized(tool, 'description')),
      problem: text(pickLocalized(tool, 'useCase')),
    },
    // 面向二：安裝與用法（I/O 契約由 plan 提供，此處不偽造）
    usage: {
      installCommand: text(install.command),
      installMethod: text(install.method),
      invocation: `node cli.js invoke ${tool.id} [args...]`,
      triggers: asList(tool.triggers).slice(0, 12),
      capabilities: asList(tool.capabilities),
    },
    // 面向三：適用與限制
    boundaries: {
      advantages: asList(pickLocalized(tool, 'advantages')),
      limits: asList(pickLocalized(tool, 'negativeConstraints')),
      // 授權與維護：能不能改、能不能商用、還有沒有人維護（無 repoMeta 為 null）
      repo: summarizeRepo(tool, options),
    },
    // 面向四：競品比較
    comparison: {
      peers,
      basis: '同分類工具，按星數排序（最多三筆）',
    },
  };
}

/**
 * 授權與維護的兩行文字（CLI 解說與 Web 解說對話框共用）。
 *
 * @param {object|null} repo - explainTool().boundaries.repo
 * @returns {string[]}
 */
export function formatRepoLines(repo) {
  if (!repo) return ['📜 授權與維護：尚無倉庫資料'];
  return [
    `📜 授權：${repo.obligation}`,
    `🛠 維護：${repo.maintenanceLabel}`,
  ];
}

/**
 * 純文字格式化（CLI 與文件範本共用；MCP / Web 直接吃結構化物件）。
 *
 * @param {object} ex - explainTool() 的回傳值
 * @returns {string}
 */
export function formatExplainText(ex) {
  if (!ex) return '';
  const lines = [];
  lines.push(`【工具解說】${ex.name}（${ex.id}）`);
  lines.push(`  ${ex.category} · ${ex.language} · ⭐ ${ex.stars}`);
  lines.push('');
  lines.push('一、定位與痛點');
  lines.push(`  是什麼：${ex.positioning.oneLiner || '尚無登錄描述'}`);
  lines.push(`  解決什麼：${ex.positioning.problem || '尚無登錄場景'}`);
  lines.push('');
  lines.push('二、安裝與用法');
  lines.push(`  安裝：${ex.usage.installCommand || '尚無登錄安裝指令'}`);
  lines.push(`  本系統調用：${ex.usage.invocation}`);
  if (ex.usage.triggers.length) lines.push(`  觸發詞：${ex.usage.triggers.join('、')}`);
  if (ex.usage.capabilities.length) lines.push(`  能力：${ex.usage.capabilities.join('、')}`);
  lines.push('');
  lines.push('三、適用與限制');
  if (ex.boundaries.advantages.length) {
    ex.boundaries.advantages.forEach((a) => lines.push(`  ✅ ${a}`));
  } else {
    lines.push('  ✅ 尚無登錄優勢');
  }
  if (ex.boundaries.limits.length) {
    ex.boundaries.limits.forEach((l) => lines.push(`  🚫 ${l}`));
  } else {
    lines.push('  🚫 尚無登錄限制');
  }
  lines.push(...formatRepoLines(ex.boundaries.repo).map((l) => `  ${l}`));
  lines.push('');
  lines.push('四、競品比較');
  if (ex.comparison.peers.length) {
    ex.comparison.peers.forEach((p) => lines.push(`  - ${p.name}（${p.id}，⭐ ${p.stars}）：${p.oneLiner}`));
    lines.push(`  （${ex.comparison.basis}）`);
  } else {
    lines.push('  同分類尚無其他工具可比較');
  }
  return lines.join('\n');
}
