import test from 'node:test';
import assert from 'node:assert/strict';
import { splitFrontMatter, parseFrontMatterDescription } from '../core/front-matter.js';
import { parseMarkdownDescription } from '../scripts/scan-monorepo.js';

// 2026-12-22 RCA：269 筆子工具描述只剩 YAML block 指示符（> / >- / | / |-）。
const md = (fmBody, body = '\n# Title\n\nBody paragraph.\n') => `---\n${fmBody}\n---\n${body}`;

test('folded > joins lines with spaces', () => {
  const s = md('name: react-components\ndescription: >\n  Converts Stitch designs\n  into React components.\nlicense: MIT');
  assert.equal(parseMarkdownDescription(s), 'Converts Stitch designs into React components.');
});

test('folded >- (strip) behaves the same', () => {
  const s = md('description: >-\n  Line one\n  line two\nname: x');
  assert.equal(parseMarkdownDescription(s), 'Line one line two');
});

test('literal | keeps newlines', () => {
  const s = md('description: |\n  First line\n  Second line\nname: x');
  assert.equal(parseMarkdownDescription(s), 'First line\nSecond line');
});

test('literal |- at end of front matter', () => {
  const s = md('name: x\ndescription: |-\n  Only line');
  assert.equal(parseMarkdownDescription(s), 'Only line');
});

test('folded blank line becomes a newline; trailing blanks dropped', () => {
  const fm = 'description: >\n  Para one\n  continues.\n\n  Para two.\n\nname: x';
  assert.equal(parseFrontMatterDescription(fm), 'Para one continues.\nPara two.');
});

test('CRLF files parse', () => {
  const s = '---\r\nname: x\r\ndescription: >-\r\n  Windows\r\n  line endings\r\n---\r\n# T\r\n';
  assert.equal(parseMarkdownDescription(s), 'Windows line endings');
});

test('indicator with indentation digit or trailing comment', () => {
  assert.equal(parseFrontMatterDescription('description: >2\n  a\n  b'), 'a b');
  assert.equal(parseFrontMatterDescription('description: |- # note\n  a'), 'a');
});

test('plain and quoted single-line values', () => {
  assert.equal(parseFrontMatterDescription('description: Plain text here'), 'Plain text here');
  assert.equal(parseFrontMatterDescription('description: "Quoted: with colon"'), 'Quoted: with colon');
  assert.equal(parseFrontMatterDescription("description: 'single # not a comment'"), 'single # not a comment');
});

test('multi-line plain and unclosed quoted scalars join continuation lines', () => {
  assert.equal(parseFrontMatterDescription('description: starts here\n  and continues\nname: x'), 'starts here and continues');
  assert.equal(parseFrontMatterDescription('description: "starts here\n  and ends"\nname: x'), 'starts here and ends');
});

test('nested description key is ignored; never returns a bare indicator', () => {
  assert.equal(parseFrontMatterDescription('metadata:\n  description: nested\nname: x'), '');
  assert.equal(parseFrontMatterDescription('description: >\nname: x'), '');
});

test('splitFrontMatter needs a closing --- on its own line', () => {
  const { fm, body } = splitFrontMatter('---\ndescription: a---b\n---\nbody');
  assert.equal(fm, 'description: a---b');
  assert.equal(body, 'body');
  assert.equal(splitFrontMatter('# no front matter').fm, null);
});

test('empty block falls back to first body paragraph', () => {
  assert.equal(parseMarkdownDescription(md('description: >\nname: x')), 'Body paragraph.');
});
