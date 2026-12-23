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

/** 描述長度上限（2026-12-23 由 200 提高：claude-skills 434 筆中 366 筆超過 200，中位數 381，截斷會丟掉檢索文字） */
export const MAX_DESCRIPTION = 1000;

/**
 * 從 Markdown 內容萃取描述（取代 scanner-utils.js）
 */
export function parseMarkdownDescription(content) {
  const { fm, body } = splitFrontMatter(content);
  if (fm !== null) {
    const value = parseFrontMatterDescription(fm);
    if (value) return value.slice(0, MAX_DESCRIPTION);
    content = body.trim();
  } else {
    content = body;
  }
  const paragraphs = content.split('\n\n');
  const firstP = paragraphs.find(p => p.trim() && !p.startsWith('#') && !p.startsWith('!') && !p.startsWith('<') && !p.startsWith('-'));
  return firstP ? firstP.replace(/\n/g, ' ').trim().slice(0, MAX_DESCRIPTION) : '';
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
 * 倉庫裡只要有任何一般的 SKILL.md，就只收 SKILL.md 目錄與連結到的檔案，不收只有 README.md 的目錄
 * （2026-12-23：claude-skills 會多出 96 個外掛／分類根目錄與稽核報告，不是技能）；
 * 完全沒有 SKILL.md 的倉庫仍以 README.md 為準。
 * @returns {{subTools: object[], skipped: {duplicate: number, dead: number, linkedDirs: number, readmeOnly: number, testDirs: number, placeholder: number}}}
 */
// 測試用目錄：裡面的 SKILL.md 是給測試讀的樣本（「A skill with invalid characters in the name」），不是技能
// （2026-12-23：pi、openai-plugins 等共 23 筆曾被收錄）。examples 不在此列——nuwa-skill 的 examples 是完整可用的技能。
export const TEST_DIRS = new Set(['test', 'tests', '__tests__', 'fixtures', '__fixtures__', 'testdata']);
// Anthropic 技能範本的佔位描述：範本不是技能
const PLACEHOLDER = /^replace with (a )?description of the skill/i;

export function scanDirectory(repoDir) {
  const links = listSymlinks(repoDir);
  const isRegularFile = (rel) => !links.has(rel) && existsSync(join(repoDir, rel)) && statSync(join(repoDir, rel)).isFile();
  const subTools = [];
  const skipped = { duplicate: 0, dead: 0, linkedDirs: 0, readmeOnly: 0, testDirs: 0, placeholder: 0 };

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
      if (TEST_DIRS.has(entry.toLowerCase())) { skipped.testDirs++; continue; }

      let docRel = null;
      for (const name of ['SKILL.md', 'README.md']) {
        // 先查連結表：Linux／macOS 上死連結是真的懸空連結，existsSync 會跟進去回 false，死連結就漏算
        // （Windows 上它是文字檔所以存在；2026-12-23 CI 只在 Linux 失敗的根因）
        const rel = `${relativePath}/${name}`;
        if (links.has(rel) || existsSync(join(fullPath, name))) { docRel = rel; break; }
      }
      if (docRel) {
        let readFrom = docRel;
        let subpath = relativePath;
        let kind = docRel.endsWith('/SKILL.md') ? 'skill' : 'readme';
        if (links.has(docRel)) {
          kind = 'linked';
          const r = resolveLinkedDoc(docRel, links.get(docRel), isRegularFile);
          if (r.action !== 'use') { skipped[r.action]++; readFrom = null; }
          else { readFrom = r.targetPath; subpath = r.targetPath; }
        }
        if (readFrom) {
          const desc = parseMarkdownDescription(readFileSync(join(repoDir, readFrom), 'utf-8'));
          if (desc && PLACEHOLDER.test(desc)) skipped.placeholder++;
          else if (desc) subTools.push({ name: toDisplayName(entry), description: desc, subpath, kind });
        }
      }
      traverse(fullPath, relativePath);
    }
  }

  traverse(repoDir, '');
  const hasSkills = subTools.some((x) => x.kind === 'skill');
  const kept = subTools.filter((x) => !(hasSkills && x.kind === 'readme'));
  skipped.readmeOnly = subTools.length - kept.length;
  return { subTools: kept.map(({ kind, ...rest }) => rest), skipped };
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
    if (skipped.duplicate || skipped.dead || skipped.linkedDirs || skipped.readmeOnly) {
      console.log(`略過：連結重複 ${skipped.duplicate}、死連結 ${skipped.dead}、連結目錄 ${skipped.linkedDirs}、只有 README 的目錄 ${skipped.readmeOnly}、測試目錄 ${skipped.testDirs}、範本佔位 ${skipped.placeholder}`);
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
