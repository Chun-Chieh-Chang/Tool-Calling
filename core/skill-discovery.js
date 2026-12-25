/**
 * @module skill-discovery
 * Search and install agent skills from multiple sources.
 * Wraps npx skills CLI with local caching and GitHub API fallback.
 */

import { execSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { validateSkillSource, filterSafeSkillResults } from './skill-security.js';

const CACHE_DIR = join(homedir(), '.tool-calling', 'skills-cache');
const CACHE_FILE = join(CACHE_DIR, 'skills.json');

// ─── Cache Management ────────────────────────────────────────────────────────

function ensureCacheDir() {
  if (!existsSync(CACHE_DIR)) {
    mkdirSync(CACHE_DIR, { recursive: true });
  }
}

function loadCache() {
  try {
    return JSON.parse(readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveCache(data) {
  ensureCacheDir();
  writeFileSync(CACHE_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// ─── Primary Source: Skills.sh CLI ───────────────────────────────────────────

/**
 * Search skills using npx skills find
 * Returns array of skill objects with metadata
 */
export function searchSkills(query, limit = 10) {
  const cache = loadCache();
  const cacheKey = `${query}_${limit}`;
  
  // Check cache (valid for 1 hour)
  if (cache[cacheKey] && Date.now() - cache[cacheKey].timestamp < 3600000) {
    return filterSafeSkillResults(cache[cacheKey].results);
  }
  
  try {
    const bin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const q = String(query ?? '');
    const lim = String(Number.isFinite(Number(limit)) ? Number(limit) : 10);
    let output = '';
    try {
      output = execFileSync(bin, ['skills', 'find', q, '--limit', lim, '--json'], {
        encoding: 'utf8',
        timeout: 30000,
        stdio: ['pipe', 'pipe', 'ignore'],
        shell: process.platform === 'win32',
      });
    } catch {
      output = execFileSync(bin, ['skills', 'find', q, '--limit', lim], {
        encoding: 'utf8',
        timeout: 30000,
        stdio: ['pipe', 'pipe', 'ignore'],
        shell: process.platform === 'win32',
      });
    }
    
    let results = [];
    try {
      results = JSON.parse(output);
    } catch {
      results = parseSkillOutput(output);
    }
    
    const safeResults = filterSafeSkillResults(results);
    cache[cacheKey] = { results: safeResults, timestamp: Date.now() };
    saveCache(cache);
    
    return safeResults;
  } catch (error) {
    console.error(`Skill search failed for "${query}":`, error.message);
    return [];
  }
}

function parseSkillOutput(output) {
  const lines = output.split('\n').filter(Boolean);
  const results = [];

  // 注意：owner 與 repo 必須容許連字號與點，否則 `vercel-labs/skills@react`
  // 會被靜默截斷成 `labs/skills@react`（產生錯誤的 id 與 URL）。
  // 前方的 (?:^|[\s|]) 確保不會從單字的尾端開始匹配。
  const SKILL_LINE = /(?:^|[\s|])([\w.-]+\/[\w.-]+@[\w.-]+)\s+\d+\s+installs?/;

  for (const line of lines) {
    const match = line.match(SKILL_LINE);
    if (match) {
      const id = match[1];
      results.push({
        id,
        name: id.split('@')[1] || id.split('/').pop(),
        source: 'skills.sh',
        url: `https://skills.sh/${id}`,
        description: line.replace(id, '').trim(),
      });
    }
  }
  
  return filterSafeSkillResults(results).slice(0, parseInt(process.env.SKILL_LIMIT || '10'));
}

// 純函式，導出供單元測試（tests/skill-discovery-unit.test.js）使用
export { parseSkillOutput };

// ─── Secondary Source: GitHub Search ─────────────────────────────────────────

/**
 * Search skills via GitHub API (fallback)
 */
export async function searchSkillsGitHub(query, limit = 10) {
  try {
    const encodedQuery = encodeURIComponent(query);
    const apiUrl = `https://api.github.com/search/code?q=${encodedQuery}+filename:SKILL.md&per_page=${limit}`;
    
    const response = await fetch(apiUrl, {
      headers: {
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'Tool-Calling-Skill-Aggregator'
      },
      signal: AbortSignal.timeout(8000)
    });

    if (!response.ok) {
      throw new Error(`GitHub API error: ${response.status}`);
    }

    const data = await response.json();
    const results = [];

    for (const item of data.items || []) {
      const pathParts = item.path.split('/');
      const orgName = pathParts[1];
      const repoName = pathParts[2];
      const skillName = item.name.replace('.md', '');
      
      results.push({
        id: `${orgName}/${repoName}@${skillName}`,
        name: skillName,
        description: item.repository?.description || `Skill: ${skillName}`,
        url: item.html_url,
        source: 'github',
        installs: 0,
        tags: item.repository?.topics || []
      });
    }

    return filterSafeSkillResults(results);
  } catch (err) {
    console.warn('[skill-discovery] GitHub search failed:', err.message);
    return [];
  }
}

// ─── Aggregated Search ───────────────────────────────────────────────────────

/**
 * Search skills from all available sources
 * Combines results from skills.sh CLI and GitHub API
 */
export async function searchAllSkills(query, limit = 10) {
  const allResults = new Map();
  
  // Try primary source first
  const primaryResults = searchSkills(query, limit);
  for (const skill of primaryResults) {
    allResults.set(skill.id, skill);
  }
  
  // Fallback to GitHub if few results
  if (allResults.size < limit / 2) {
    const githubResults = await searchSkillsGitHub(query, limit);
    for (const skill of githubResults) {
      allResults.set(skill.id, skill);
    }
  }
  
  return filterSafeSkillResults(Array.from(allResults.values()));
}

// ─── Skill Installation ──────────────────────────────────────────────────────

/**
 * skillId 格式驗證（白名單）。
 *
 * 只接受 skill id 會用到的字元。擋掉空白、;`&|$()<> 等 shell 元字元，
 * 因此 `foo; rm -rf /` 這類注入在進入執行層之前就會被拒絕。
 * 這是第一道防線（縱深防禦）：即便底層改回用 shell 執行，也無法注入。
 */
const SAFE_SKILL_ID = /^[\w.:@/-]+$/;

export function installSkill(skillId) {
  const id = String(skillId ?? '').trim();

  if (!id) {
    return { success: false, message: '缺少 skillId' };
  }
  if (!SAFE_SKILL_ID.test(id) || id.includes('..')) {
    return { success: false, message: `無效的 skillId: ${id}` };
  }

  // 第二道防線：來源供應鏈安全檢查（阻擋 surge.sh / 免費 tunnel / 已知惡意 repo 與作者）
  const securityCheck = validateSkillSource(id);
  if (!securityCheck.allowed) {
    return {
      success: false,
      blocked: true,
      code: securityCheck.code,
      message: securityCheck.reason,
    };
  }

  try {
    // CWE-78 修復：原本是 execSync(`npx skills add ${skillId} --yes`) —— 把外部輸入直接
    // 插值進 shell 命令字串，攻擊者傳 `foo; rm -rf /` 就能執行任意指令。
    // 改為 execFileSync + 參數陣列，參數不經 shell 解析。Windows 上 npx 是 npx.cmd，需 shell: true，
    // 但因為參數是陣列，Node 會正確 quote，仍不會被注入。

    const bin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    execFileSync(bin, ['skills', 'add', id, '--yes'], {
      stdio: 'inherit',
      timeout: 60000,
      shell: process.platform === 'win32',
    });
    return {
      success: true,
      message: `Installed ${id}`,
      ...(securityCheck.warnings?.length ? { warnings: securityCheck.warnings } : {}),
    };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

export function listSkills() {
  try {
    const output = execSync('npx skills list', { encoding: 'utf8' });
    return output.split('\n').filter(line => line.trim() && !line.startsWith('Project'));
  } catch (error) {
    return [];
  }
}

export function isSkillCliAvailable() {
  try {
    // Method 1: Try direct npx call with full timeout
    try {
      execSync('npx skills --version', { 
        timeout: 45000, 
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });
      return true;
    } catch (e1) {
      // Method 2: Check if npx exists first
      try {
        execSync('npx --version', { timeout: 5000, stdio: 'pipe' });
        // npx exists, try skills again with longer timeout
        try {
          execSync('npx skills --version', { 
            timeout: 60000, 
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true
          });
          return true;
        } catch (e2) {
          // Skills CLI not available yet, but npx works
          console.warn('[skill-discovery] npx available but skills CLI not responding. Will attempt on first use.');
          return true; // Assume available, will download on first use
        }
      } catch (e3) {
        // Method 3: Check for skills in common locations
        const paths = [
          'node_modules/.bin/skills',
          './node_modules/.bin/skills',
          'C:\\Users\\' + process.env.USERNAME + '\\AppData\\Roaming\\npm\\skills.cmd',
          'C:\\Program Files\\nodejs\\npx.cmd'
        ];
        
        for (const p of paths) {
          try {
            execSync(`"${p}" --version`, { timeout: 5000, stdio: 'pipe' });
            return true;
          } catch {}
        }
        
        return false;
      }
    }
  } catch {
    return false;
  }
}

// ─── Skill Details ───────────────────────────────────────────────────────────

export async function getSkillDetails(repo, skillName) {
  try {
    const branches = ['main', 'master', 'dev'];
    
    for (const branch of branches) {
      try {
        const response = await fetch(
          `https://raw.githubusercontent.com/${repo}/${branch}/skills/${skillName}/SKILL.md`,
          { signal: AbortSignal.timeout(5000) }
        );
        
        if (response.ok) {
          const content = await response.text();
          return { content, branch };
        }
      } catch (err) {
        continue;
      }
    }
    
    return null;
  } catch (error) {
    return null;
  }
}
