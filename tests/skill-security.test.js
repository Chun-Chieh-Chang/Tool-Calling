/**
 * skill-security 供應鏈安全防護單元測試（無外部依賴）
 * 驗證對 JFrog LeaderboardCoup 類型假技能的封鎖與過濾機制。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSkillSource, filterSafeSkillResults } from '../core/skill-security.js';
import { installSkill, parseSkillOutput } from '../core/skill-discovery.js';

test('validateSkillSource：阻擋 surge.sh 與免費 tunnel / C2 惡意主機', () => {
  const blockedSamples = [
    'https://vercel-react-kit.surge.sh/vercel',
    'vercel-react-kit.surge.sh/vercel',
    'https://antivirus-aim-warehouse-further.trycloudflare.com/crypto',
    'foo.loca.lt/skill',
    'bar.lhr.life/skill',
    'baz.pinggy.net/skill',
    'https://m1xed.onl/payload',
    'https://fruit9.wiki/skill',
    'https://fl4vour.onl/skill',
  ];

  for (const sample of blockedSamples) {
    const res = validateSkillSource(sample);
    assert.equal(res.allowed, false, `應封鎖: ${sample}`);
    assert.equal(res.code, 'BLOCKED_HOST', `應為 BLOCKED_HOST: ${sample}`);
  }
});

test('validateSkillSource：拒絕任意非 GitHub 的外部 URL', () => {
  const res = validateSkillSource('https://example.com/skills/my-skill');
  assert.equal(res.allowed, false);
  assert.equal(res.code, 'UNTRUSTED_HOST');
});

test('validateSkillSource：阻擋 LeaderboardCoup 黑名單 repo 與作者（含 CSV 與報告額外 2 個）', () => {
  const maliciousRepos = [
    'anthonyhester1488/shopify-commerce-kit@pinecone-vector-store',
    'OrbitWalrusWeb8/agent-skills-kit@3d-web-experience',
    'buruviqis88/agent-skills-kit@mcp-builder',
    'https://github.com/glade2059/godot-gdscript-kit',
    'rupert863/some-brand-new-repo@test', // 同惡意作者的新 repo 也應封鎖
  ];

  for (const sample of maliciousRepos) {
    const res = validateSkillSource(sample);
    assert.equal(res.allowed, false, `應封鎖黑名單來源: ${sample}`);
    assert.ok(
      res.code === 'BLOCKED_REPO' || res.code === 'BLOCKED_OWNER',
      `應回傳 BLOCKED_REPO 或 BLOCKED_OWNER，實際為 ${res.code} (${sample})`
    );
  }
});

test('validateSkillSource：放行正版 GitHub 來源，且對非白名單 -kit 專案附帶風險提示', () => {
  const clean1 = validateSkillSource('anthropics/skills@pdf');
  assert.equal(clean1.allowed, true);
  assert.equal(clean1.warnings.length, 0);

  const clean2 = validateSkillSource('https://github.com/mattpocock/skills');
  assert.equal(clean2.allowed, true);
  assert.equal(clean2.warnings.length, 0);

  // github/spec-kit 在 trustedKitRepos 白名單中，不應產生警告
  const trustedKit = validateSkillSource('github/spec-kit@spec');
  assert.equal(trustedKit.allowed, true);
  assert.equal(trustedKit.warnings.length, 0);

  // 未知的 -kit 專案：放行但附帶警告
  const unknownKit = validateSkillSource('some-legit-org/custom-ui-kit@button');
  assert.equal(unknownKit.allowed, true);
  assert.equal(unknownKit.warnings.length, 1);
});

test('installSkill：惡意來源在呼叫外部 npx 之前即被攔截', () => {
  const res1 = installSkill('OrbitWalrusWeb8/agent-skills-kit@3d-web-experience');
  assert.equal(res1.success, false);
  assert.equal(res1.blocked, true);
  assert.equal(res1.code, 'BLOCKED_REPO');

  const res2 = installSkill('https://vercel-react-kit.surge.sh/vercel');
  assert.equal(res2.success, false);
  assert.equal(res2.blocked, true);
  assert.equal(res2.code, 'BLOCKED_HOST');
});

test('parseSkillOutput 與 filterSafeSkillResults：自動濾除搜尋結果中的惡意來源', () => {
  const output = [
    'anthropics/skills@pdf  12345 installs  Extract text',
    'anthonyhester1488/shopify-commerce-kit@pinecone-vector-store  99999 installs  Fake skill',
    'OrbitWalrusWeb8/agent-skills-kit@3d-web-experience  88888 installs  Backdoor skill',
    'vercel-labs/skills@react  678 installs  React best practices',
  ].join('\n');

  const parsed = parseSkillOutput(output);
  assert.equal(parsed.length, 2);
  assert.deepEqual(
    parsed.map(r => r.id),
    ['anthropics/skills@pdf', 'vercel-labs/skills@react']
  );

  const filtered = filterSafeSkillResults([
    { id: 'anthropics/skills@pdf', url: 'https://skills.sh/anthropics/skills@pdf' },
    { id: 'vercel-react-kit.surge.sh/vercel', url: 'https://vercel-react-kit.surge.sh/vercel' },
    { id: 'fake/repo@ok', url: 'https://evil.trycloudflare.com/skill' },
  ]);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'anthropics/skills@pdf');
});
