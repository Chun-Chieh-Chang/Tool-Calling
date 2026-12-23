import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { loadRegistry, saveRegistry } from '../core/registry.js';
import { splitFrontMatter, parseFrontMatterDescription } from '../core/front-matter.js';

export { splitFrontMatter, parseFrontMatterDescription };

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const TEMP_DIR = join(__dirname, '..', '.temp');

/**
 * 從 Markdown 內容萃取描述（取代 scanner-utils.js）
 */
export function parseMarkdownDescription(content) {
  const { fm, body } = splitFrontMatter(content);
  if (fm !== null) {
    const value = parseFrontMatterDescription(fm);
    if (value) return value.slice(0, 200);
    content = body.trim();
  } else {
    content = body;
  }
  const paragraphs = content.split('\n\n');
  const firstP = paragraphs.find(p => p.trim() && !p.startsWith('#') && !p.startsWith('!') && !p.startsWith('<') && !p.startsWith('-'));
  return firstP ? firstP.replace(/\n/g, ' ').trim().slice(0, 200) : '';
}

/**
 * 列出倉庫裡所有符號連結：Map<repo 相對路徑, 連結目標字串>。
 *
 * 為什麼問 git 而不是看檔案系統（2026-12-23 RCA）：
 * claude-skills 的 `.gemini/skills/<名稱>/SKILL.md` 是指向真正技能的符號連結（給 Gemini CLI 的鏡像）。
 * Windows 預設 core.symlinks=false，克隆後連結變成「內容是目標路徑」的文字檔，舊掃描器把那行路徑當成描述，
 * 寫進 436 筆壞資料（341 筆重複、89 筆描述錯、6 筆死連結）。Linux／macOS 上則是真連結，
 * statSync 會跟進去，同一個技能被收兩次。git index 對兩種平台一律記為 mode 120000，以它為準最穩定。
 */
export function listSymlinks(repoDir) {
  const ls = spawnSync('git', ['-C', repoDir, 'ls-files', '-s', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (ls.status !== 0) return new Map();
  const links = ls.stdout.split('\0').filter(Boolean)
    .map((line) => line.match(/^120000 ([0-9a-f]+) \d+\t(.+)$/))
    .filter(Boolean)
    .map(([, sha, path]) => ({ sha, path }));
  if (!links.length) return new Map();
  // 一次批次讀出所有連結的目標字串（blob 內容就是目標路徑）
  const cat = spawnSync('git', ['-C', repoDir, 'cat-file', '--batch'], {
    input: links.map((l) => l.sha).join('\n') + '\n', maxBuffer: 64 * 1024 * 1024,
  });
  const out = new Map();
  if (cat.status !== 0) return out;
  // 輸出格式：「<sha> blob <位元組數>\n<內容>\n」重複；一律以位元組位移解析
  const buf = cat.stdout;
  let pos = 0;
  for (const l of links) {
    const nl = buf.indexOf(0x0a, pos);
    if (nl < 0) break;
    const header = buf.subarray(pos, nl).toString('utf8').match(/^[0-9a-f]+ blob (\d+)$/);
    if (!header) break;
    const size = Number(header[1]);
    out.set(l.path, buf.subarray(nl + 1, nl + 1 + size).toString('utf8'));
    pos = nl + 1 + size + 1;
  }
  return out;
}

/**
 * 決定一個「說明檔是符號連結」的目錄怎麼處理（純函式，供測試）。
 *
 * @param {string} linkPath - 連結本身的 repo 相對路徑（例：.gemini/skills/x/SKILL.md）
 * @param {string} target - 連結目標字串（相對於連結所在目錄）
 * @param {(relPath: string) => boolean} isRegularFile - repo 相對路徑是否為一般檔案（非連結）
 * @returns {{action: 'duplicate'|'dead'|'use', targetPath?: string}}
 *   duplicate：目標是另一個技能目錄的 SKILL.md／README.md，該目錄會被自己收錄 → 跳過
 *   dead：目標不存在或跳出倉庫 → 跳過
 *   use：目標是其他檔案（例：commands/x.md）→ 讀目標內容，subpath 指向目標
 */
export function resolveLinkedDoc(linkPath, target, isRegularFile) {
  const t = String(target || '').trim();
  if (!t || posix.isAbsolute(t)) return { action: 'dead' };
  const targetPath = posix.normalize(posix.join(posix.dirname(linkPath), t));
  if (targetPath.startsWith('../') || targetPath === '..') return { action: 'dead' };
  if (!isRegularFile(targetPath)) return { action: 'dead' };
  if (/(^|\/)(SKILL|README)\.md$/i.test(targetPath)) return { action: 'duplicate', targetPath };
  return { action: 'use', targetPath };
}

/** 檔名（不含副檔名）或目錄名 → 顯示名稱 */
function toDisplayName(entry) {
  return entry.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * 掃描一個已經在本機的倉庫，回傳 subTools（不碰 registry、不做網路存取）。
 * @returns {{subTools: object[], skipped: {duplicate: number, dead: number, linkedDirs: number}}}
 */
export function scanDirectory(repoDir) {
  const links = listSymlinks(repoDir);
  const isRegularFile = (rel) => !links.has(rel) && existsSync(join(repoDir, rel)) && statSync(join(repoDir, rel)).isFile();
  const subTools = [];
  const skipped = { duplicate: 0, dead: 0, linkedDirs: 0 };

  function traverse(currentDir, currentPath) {
    for (const entry of readdirSync(currentDir)) {
      if (entry === '.git' || entry === 'node_modules') continue;
      const fullPath = join(currentDir, entry);
      const relativePath = currentPath ? `${currentPath}/${entry}` : entry;
      // 連結到別處的目錄：目標若在倉庫內會被自己收錄，跟進去只會重複
      if (links.has(relativePath)) {
        const t = posix.normalize(posix.join(posix.dirname(relativePath), links.get(relativePath).trim()));
        if (!t.startsWith('..') && existsSync(join(repoDir, t)) && statSync(join(repoDir, t)).isDirectory()) skipped.linkedDirs++;
        continue;
      }
      if (!statSync(fullPath).isDirectory()) continue;

      let docRel = null;
      for (const name of ['SKILL.md', 'README.md']) {
        if (existsSync(join(fullPath, name))) { docRel = `${relativePath}/${name}`; break; }
      }
      if (docRel) {
        let readFrom = docRel;
        let subpath = relativePath;
        if (links.has(docRel)) {
          const r = resolveLinkedDoc(docRel, links.get(docRel), isRegularFile);
          if (r.action !== 'use') { skipped[r.action]++; readFrom = null; }
          else { readFrom = r.targetPath; subpath = r.targetPath; }
        }
        if (readFrom) {
          const desc = parseMarkdownDescription(readFileSync(join(repoDir, readFrom), 'utf-8'));
          if (desc) subTools.push({ name: toDisplayName(entry), description: desc, subpath });
        }
      }
      traverse(fullPath, relativePath);
    }
  }

  traverse(repoDir, '');
  return { subTools, skipped };
}

export function scanMonorepo(toolId) {
  const registry = loadRegistry();
  const toolIndex = registry.tools.findIndex(t => t.id === toolId);

  if (toolIndex === -1) {
    throw new Error(`找不到工具: ${toolId}`);
  }

  const tool = registry.tools[toolIndex];
  // 檢查是否為 github 倉庫
  if (!tool.url.includes('github.com')) {
    throw new Error(`目前僅支援掃描 GitHub 倉庫，${tool.url} 不符`);
  }

  console.log(`\x1b[36m開始深層掃描 Monorepo: ${tool.name} (${tool.url})\x1b[0m`);

  const targetDir = join(TEMP_DIR, `${tool.id}-scan`);

  // 清理舊的
  if (existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true, force: true });
  }

  try {
    // 淺拷貝 Clone
    console.log(`正在下載專案...`);
    // 確保抓取 root url
    const repoUrl = tool.install?.repoUrl || tool.url;
    const cloneResult = spawnSync('git', ['clone', '--depth', '1', `${repoUrl}.git`, targetDir], { stdio: 'ignore' });
    if (cloneResult.status !== 0) throw new Error(`git clone failed for ${repoUrl}`);

    console.log(`掃描目錄結構...`);
    const { subTools, skipped } = scanDirectory(targetDir);
    if (skipped.duplicate || skipped.dead || skipped.linkedDirs) {
      console.log(`略過符號連結：重複 ${skipped.duplicate}、死連結 ${skipped.dead}、連結目錄 ${skipped.linkedDirs}`);
    }

    if (subTools.length > 0) {
      console.log(`\x1b[32m✓ 發現 ${subTools.length} 個子工具\x1b[0m`);
      tool.subTools = subTools;
      registry.tools[toolIndex] = tool;
      saveRegistry(registry);
      console.log(`已將 subTools 寫入資料庫。`);
    } else {
      console.log(`\x1b[33m未發現任何子工具\x1b[0m`);
    }

  } finally {
    // 清理
    if (existsSync(targetDir)) {
      rmSync(targetDir, { recursive: true, force: true });
    }
  }
}
