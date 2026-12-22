/**
 * sync-daemon.js — 背景快照同步精靈
 *
 * 在背景持續執行，定時更新 GitHub Stars 與快照。
 * 適合需要即時 delta 資料又不依賴 CI/CD cron 的場景。
 *
 * 使用：
 *   npm run daemon            # 前景執行 (Ctrl+C 停止)
 *   npm run daemon:start      # Windows：註冊為背景任務
 *   npm run daemon:stop       # Windows：停止背景任務
 *
 * 輪詢間隔預設 6 小時，可用環境變數 DAEMON_INTERVAL_MS 覆寫。
 */

import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRegistry, saveRegistry } from '../core/registry.js';
import { loadSnapshot, saveSnapshot, parseOwnerRepo } from '../core/snapshot.js';
import { extractRepoMeta } from '../core/stars.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const INTERVAL_MS = parseInt(process.env.DAEMON_INTERVAL_MS || `${6 * 3600000}`, 10);

async function syncOnce() {
  const registry = loadRegistry();
  const snap = loadSnapshot();
  let updated = 0;
  let metaUpdated = 0;
  const checkedAt = new Date().toISOString();

  // 支援 CI 環境：提供 GITHUB_TOKEN 可突破匿名 API 60 次/小時速率限制
  const token = process.env.GITHUB_TOKEN;
  const headers = { 'User-Agent': 'Tool-Calling-Daemon' };
  if (token && token.length > 10) headers['Authorization'] = `token ${token}`;

  for (const tool of registry.tools) {
    if (!tool.url) continue;
    const parsed = parseOwnerRepo(tool.url);
    if (!parsed) continue;
    const fullName = `${parsed.owner}/${parsed.repo}`;
    try {
      const apiUrl = `https://api.github.com/repos/${parsed.owner}/${parsed.repo}`;
      const res = await fetch(apiUrl, { headers, signal: AbortSignal.timeout(6000) });
      if (!res.ok) continue;
      const data = await res.json();
      if (typeof data.stargazers_count === 'number') {
        snap[fullName] = data.stargazers_count;
        tool.stars = data.stargazers_count;
        updated++;
      }
      // 同一份回應順帶取授權／最後推送／封存（可改造性判斷的前提資料，零額外 API 呼叫）
      const meta = extractRepoMeta(data, checkedAt);
      if (meta) {
        tool.repoMeta = meta;
        metaUpdated++;
      }
    } catch { /* 個別失敗不影響整體 */ }
    await new Promise(r => setTimeout(r, 200)); // 避免 API rate limit
  }

  saveSnapshot(snap);
  // 2026-10-02 寫入路徑收斂：tools.json 一律經 saveRegistry()（尾端換行、
  // lastUpdated、知識圖譜同步由單一入口負責）
  saveRegistry(registry);

  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  console.log(`[${now}] ✅ 同步完成 — ${updated}/${registry.tools.length} 個工具已更新星數，${metaUpdated} 個已更新倉庫事實（授權／最後推送／封存）`);
}

async function main() {
  // 一次性模式：供 CI/CD（.github/workflows/sync-stars.yml）呼叫，同步完即退出
  const once = process.argv.includes('--once');
  if (!once) {
    console.log(`🧠 Tool-Calling 背景同步精靈啟動`);
    console.log(`   輪詢間隔：${INTERVAL_MS / 3600000} 小時`);
    console.log(`   首次同步：立即執行\n`);
  }

  await syncOnce();

  if (once) {
    process.exit(0);
  }

  setInterval(syncOnce, INTERVAL_MS);
}

main().catch(err => {
  console.error('[Daemon] 嚴重錯誤:', err);
  process.exit(1);
});
