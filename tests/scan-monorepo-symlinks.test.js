// 2026-12-23：掃描器解析符號連結（claude-skills `.gemini/skills` 鏡像曾寫入 436 筆壞資料）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { resolveLinkedDoc, listSymlinks, scanDirectory } from '../scripts/scan-monorepo.js';

test('resolveLinkedDoc：指向別的技能說明檔 → 重複', () => {
  const r = resolveLinkedDoc('.gemini/skills/a/SKILL.md', '../../../skills/a/SKILL.md', () => true);
  assert.deepEqual(r, { action: 'duplicate', targetPath: 'skills/a/SKILL.md' });
});

test('resolveLinkedDoc：指向其他檔案 → 讀目標，subpath 指向目標', () => {
  const r = resolveLinkedDoc('.gemini/skills/c/SKILL.md', '../../../commands/c.md', () => true);
  assert.deepEqual(r, { action: 'use', targetPath: 'commands/c.md' });
});

test('resolveLinkedDoc：目標不存在、跳出倉庫或為絕對路徑 → 死連結', () => {
  assert.equal(resolveLinkedDoc('x/SKILL.md', '../gone.md', () => false).action, 'dead');
  assert.equal(resolveLinkedDoc('x/SKILL.md', '../../../outside.md', () => true).action, 'dead');
  assert.equal(resolveLinkedDoc('x/SKILL.md', '/etc/passwd', () => true).action, 'dead');
  assert.equal(resolveLinkedDoc('x/SKILL.md', '', () => true).action, 'dead');
});

function git(cwd, args, input) {
  return execFileSync('git', args, { cwd, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
}

test('scanDirectory：真實 git 倉庫中的鏡像連結不重複收錄、不把路徑當描述', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'scan-links-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'test']);
  mkdirSync(join(dir, 'skills', 'real'), { recursive: true });
  writeFileSync(join(dir, 'skills', 'real', 'SKILL.md'), '---\nname: real\ndescription: A real skill that does work.\n---\n# Real\n');
  mkdirSync(join(dir, 'commands'));
  writeFileSync(join(dir, 'commands', 'cmd.md'), '---\nname: cmd\ndescription: A slash command for testing.\n---\n# /cmd\n');
  git(dir, ['add', '-A']);
  // 用 git index 直接寫入符號連結（mode 120000）：不需要作業系統建立連結的權限
  const addLink = (path, target) => {
    const sha = git(dir, ['hash-object', '-w', '--stdin'], target).trim();
    git(dir, ['update-index', '--add', '--cacheinfo', `120000,${sha},${path}`]);
  };
  addLink('.gemini/skills/real/SKILL.md', '../../../skills/real/SKILL.md');
  addLink('.gemini/skills/cmd/SKILL.md', '../../../commands/cmd.md');
  addLink('.gemini/skills/gone/SKILL.md', '../../../nope/SKILL.md');
  addLink('linked-dir', 'skills/real');
  git(dir, ['commit', '-q', '-m', 'fixture']);
  git(dir, ['checkout', '--', '.']); // 依平台寫出連結（Windows 預設為內容是目標路徑的文字檔）

  const links = listSymlinks(dir);
  assert.equal(links.size, 4);
  assert.equal(links.get('.gemini/skills/cmd/SKILL.md'), '../../../commands/cmd.md');

  const { subTools, skipped } = scanDirectory(dir);
  const byPath = Object.fromEntries(subTools.map((s) => [s.subpath, s]));
  assert.deepEqual(Object.keys(byPath).sort(), ['commands/cmd.md', 'skills/real']);
  assert.equal(byPath['skills/real'].description, 'A real skill that does work.');
  assert.equal(byPath['commands/cmd.md'].description, 'A slash command for testing.');
  assert.equal(byPath['commands/cmd.md'].name, 'Cmd');
  assert.ok(subTools.every((s) => !/^\.\.?\//.test(s.description)), '描述不可是路徑');
  assert.deepEqual(skipped, { duplicate: 1, dead: 1, linkedDirs: 1 });
});
