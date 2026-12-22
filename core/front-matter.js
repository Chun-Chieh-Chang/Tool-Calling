// 純函式模組：不可有 node: import——scripts/scan-tool.js 會被瀏覽器端
// 「加入工具庫」管線 import，而它也用這裡的解析器。

/**
 * 拆出 YAML front matter：回傳 { fm, body }；沒有 front matter 時 fm 為 null。
 * 結束分隔線必須是獨立一行的 `---`（舊寫法 indexOf('---', 3) 會誤切到
 * 描述文字內的 "---"）。CRLF 一律先正規化成 LF。
 */
export function splitFrontMatter(content) {
  const text = String(content || '').replace(/\r\n?/g, '\n');
  const m = text.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!m) return { fm: null, body: text };
  return { fm: m[1], body: text.slice(m[0].length) };
}

/**
 * 從 front matter 文字取出頂層 `description` 的完整值（不截斷）。
 *
 * 2026-10-19 RCA：SKILL.md 大量使用 YAML block scalar `description: >-`，
 * 舊 regex 只抓到 ">-" 就回傳。2026-12-22 RCA：registry 仍殘留 269 筆
 * 子工具描述是 `>`、`>-`、`|`、`|-`（2026-07 舊版掃描寫入），且
 * scan-tool.js 還留著同款單行 regex——故收斂成單一共用函式。
 *   |  literal → 各行以換行串接；>  folded → 以空白串接、空行視為段落換行。
 *   縮排比 key 深的行屬於 block；遇到下一個不縮排的行（下一個 key）即結束。
 */
export function parseFrontMatterDescription(fm) {
  if (!fm) return '';
  const lines = String(fm).replace(/\r\n?/g, '\n').split('\n');
  const idx = lines.findIndex(l => /^description:(\s|$)/.test(l));
  if (idx === -1) return '';
  let value = lines[idx].replace(/^description:\s*/, '').trim();
  const indicator = value.replace(/\s+#.*$/, '');
  if (/^[|>][-+]?\d*$|^[|>]\d*[-+]?$/.test(indicator)) {
    value = indicator;
    const literal = value.startsWith('|');
    const block = [];
    for (let j = idx + 1; j < lines.length; j++) {
      const line = lines[j];
      if (/^\S/.test(line)) break;
      block.push(line.trim());
    }
    while (block.length && block[block.length - 1] === '') block.pop();
    if (literal) {
      value = block.join('\n');
    } else {
      // folded：連續非空行以空白接起，空行代表換行
      value = block.reduce((acc, l) => {
        if (l === '') return acc + '\n';
        return acc === '' || acc.endsWith('\n') ? acc + l : `${acc} ${l}`;
      }, '');
    }
    return value.trim();
  }
  // plain / quoted 單行（含續行的 plain scalar：後續縮排行以空白接起）
  const cont = [];
  for (let j = idx + 1; j < lines.length; j++) {
    if (!/^\s+\S/.test(lines[j])) break;
    cont.push(lines[j].trim());
  }
  const q = value[0];
  const unclosedQuote = (q === '"' || q === "'") && (value.length < 2 || !value.endsWith(q));
  if (cont.length && (!/^['"]/.test(value) || unclosedQuote)) value = [value, ...cont].join(' ');
  return value.replace(/^['"]|['"]$/g, '').trim();
}
