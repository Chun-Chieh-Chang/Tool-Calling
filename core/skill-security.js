/**
 * @module skill-security
 * Source-level supply-chain guardrails for external agent skills (npx skills / skills.sh).
 * Defends against LeaderboardCoup-style fake skills hosted on free static/tunnel hosts
 * or known malicious GitHub repositories/owners.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BLOCKLIST_PATH = join(__dirname, '..', 'registry', 'skill-blocklist.json');

let cachedBlocklist = null;

function loadBlocklist() {
  if (cachedBlocklist) return cachedBlocklist;
  const raw = JSON.parse(readFileSync(BLOCKLIST_PATH, 'utf8'));
  cachedBlocklist = {
    blockedHostSuffixes: (raw.blockedHostSuffixes || []).map(s => s.toLowerCase()),
    trustedKitRepos: new Set((raw.trustedKitRepos || []).map(r => r.toLowerCase())),
    blockedOwners: new Set((raw.blockedOwners || []).map(o => o.toLowerCase())),
    blockedRepos: new Set((raw.blockedRepos || []).map(r => r.toLowerCase())),
  };
  return cachedBlocklist;
}

function matchesBlockedHost(hostname, suffixes) {
  const host = String(hostname || '').toLowerCase().replace(/\.+$/, '');
  if (!host) return null;
  for (const suffix of suffixes) {
    if (host === suffix || host.endsWith(`.${suffix}`)) {
      return suffix;
    }
  }
  return null;
}

/**
 * Parse a skill source identifier into normalized GitHub owner/repo or host metadata.
 * Supported safe formats:
 *   - owner/repo
 *   - owner/repo@skill-name
 *   - https://github.com/owner/repo (with optional /tree/... or @skill)
 */
export function parseSkillSource(rawInput) {
  const input = String(rawInput ?? '').trim();
  if (!input) {
    return { kind: 'invalid', reason: '缺少技能來源' };
  }

  // URL form: http(s)://...
  if (/^https?:\/\//i.test(input)) {
    let parsed;
    try {
      parsed = new URL(input);
    } catch {
      return { kind: 'invalid', reason: `無效的 URL 格式: ${input}` };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (hostname !== 'github.com' && hostname !== 'www.github.com') {
      return { kind: 'external-url', hostname, raw: input };
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 2) {
      return { kind: 'invalid', reason: `GitHub URL 缺少 owner/repo: ${input}` };
    }
    const owner = segments[0].toLowerCase();
    const repoPart = segments[1].replace(/\.git$/i, '').split('@')[0].toLowerCase();
    return {
      kind: 'github',
      owner,
      repo: `${owner}/${repoPart}`,
      repoName: repoPart,
      raw: input,
    };
  }

  // Bare host/path form (e.g. vercel-react-kit.surge.sh/vercel or host.trycloudflare.com@skill)
  const firstSegment = input.split('/')[0].split('@')[0].toLowerCase();
  if (firstSegment.includes('.')) {
    return { kind: 'bare-host', hostname: firstSegment, raw: input };
  }

  // Standard GitHub shorthand: owner/repo or owner/repo@skill
  const m = input.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:@([A-Za-z0-9_.-]+))?$/);
  if (!m) {
    return { kind: 'invalid', reason: `技能來源必須為 GitHub 的 owner/repo[@skill] 格式: ${input}` };
  }

  const owner = m[1].toLowerCase();
  const repoName = m[2].replace(/\.git$/i, '').toLowerCase();
  return {
    kind: 'github',
    owner,
    repo: `${owner}/${repoName}`,
    repoName,
    skill: m[3] || null,
    raw: input,
  };
}

/**
 * Validate whether a skill source is safe to display or install.
 * Returns { allowed, code, reason?, warnings? }
 */
export function validateSkillSource(skillId) {
  const blocklist = loadBlocklist();
  const parsed = parseSkillSource(skillId);

  if (parsed.kind === 'invalid') {
    return {
      allowed: false,
      code: 'INVALID_SOURCE',
      reason: parsed.reason,
    };
  }

  if (parsed.kind === 'external-url' || parsed.kind === 'bare-host') {
    const matchedSuffix = matchesBlockedHost(parsed.hostname, blocklist.blockedHostSuffixes);
    if (matchedSuffix) {
      return {
        allowed: false,
        code: 'BLOCKED_HOST',
        reason: `已封鎖高風險惡意技能主機 (${parsed.hostname}，命中 *.${matchedSuffix})`,
      };
    }
    return {
      allowed: false,
      code: 'UNTRUSTED_HOST',
      reason: `僅允許從 GitHub (owner/repo) 安裝技能，拒絕非 GitHub 主機來源: ${parsed.hostname}`,
    };
  }

  if (blocklist.blockedRepos.has(parsed.repo)) {
    return {
      allowed: false,
      code: 'BLOCKED_REPO',
      reason: `已封鎖已知惡意技能專案: ${parsed.repo}（來源：JFrog LeaderboardCoup 黑名單）`,
    };
  }

  if (blocklist.blockedOwners.has(parsed.owner)) {
    return {
      allowed: false,
      code: 'BLOCKED_OWNER',
      reason: `已封鎖已知惡意技能作者帳號: ${parsed.owner}（來源：JFrog LeaderboardCoup 黑名單）`,
    };
  }

  const warnings = [];
  if (parsed.repoName.endsWith('-kit') && !blocklist.trustedKitRepos.has(parsed.repo)) {
    warnings.push(
      `專案名稱 "${parsed.repo}" 以 "-kit" 結尾，近期曾被大規模用於假技能攻擊，安裝前請先人工確認作者信譽與 SKILL.md 內容。`
    );
  }

  return {
    allowed: true,
    code: 'OK',
    owner: parsed.owner,
    repo: parsed.repo,
    warnings,
  };
}

/**
 * Filter out skills whose id or url fails source security validation.
 */
export function filterSafeSkillResults(results) {
  if (!Array.isArray(results)) return [];
  const safe = [];
  for (const item of results) {
    if (!item || typeof item !== 'object') continue;
    const idCheck = validateSkillSource(item.id);
    if (!idCheck.allowed) continue;

    // Also guard item.url if it points to a blocked host (e.g. surge.sh / trycloudflare.com)
    if (item.url && /^https?:\/\//i.test(item.url)) {
      try {
        const host = new URL(item.url).hostname.toLowerCase();
        const blocklist = loadBlocklist();
        if (matchesBlockedHost(host, blocklist.blockedHostSuffixes)) {
          continue;
        }
      } catch {
        // Ignore malformed URL on metadata if id is already validated
      }
    }

    if (idCheck.warnings && idCheck.warnings.length > 0) {
      safe.push({ ...item, securityWarnings: idCheck.warnings });
    } else {
      safe.push(item);
    }
  }
  return safe;
}
