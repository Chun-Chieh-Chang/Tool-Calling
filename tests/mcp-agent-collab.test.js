import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterToolsByContext,
  pickMatchedSubTools,
  formatToolForAgent,
} from '../mcp-server.js';

const sampleTools = [
  {
    id: 'py-pdf',
    name: 'PyPDF Extractor',
    category: '文件生產力',
    language: 'python',
    install: { method: 'pip' },
    stars: 1200,
    description: 'Extract PDF text',
    description_zh: '提取 PDF 文字與表格',
    useCase: 'Extract PDF',
    useCase_zh: '將 PDF 報告轉換為 Markdown 供 RAG 使用',
    negativeConstraints: ['No OCR'],
    negativeConstraints_zh: ['不支援掃描版純圖片 PDF（無內建 OCR）'],
    advantages: ['Fast'],
    advantages_zh: ['純 Python 無需外部服務'],
  },
  {
    id: 'ts-agent-pack',
    name: 'TS Agent Pack',
    category: 'AI 代理',
    language: 'typescript',
    install: { method: 'npm' },
    stars: 3400,
    description: 'TypeScript agent skill collection',
    description_zh: 'TypeScript 代理技能集合',
    useCase: 'Multi-agent skills',
    useCase_zh: '涵蓋多種工程與自動化技能',
    negativeConstraints_zh: ['不支援 Python 原生執行環境'],
    advantages_zh: ['開箱即用'],
    subTools: [
      { name: 'db-migrator', description: 'Database schema migration', description_zh: '資料庫結構遷移工具' },
      { name: 'vector-eval', description: 'Evaluate vector search', description_zh: '評估向量資料庫檢索品質與召回率' },
      { name: 'ui-audit', description: 'Check responsive layout', description_zh: '檢查響應式版面與無障礙對比度' },
      { name: 'log-cleaner', description: 'Clean logs', description_zh: '清理重複開發日誌' },
    ],
  },
];

test('filterToolsByContext：依 language 與 installMethod 精準過濾', () => {
  assert.equal(filterToolsByContext(sampleTools, {}).length, 2);
  const pyOnly = filterToolsByContext(sampleTools, { language: 'Python' });
  assert.equal(pyOnly.length, 1);
  assert.equal(pyOnly[0].id, 'py-pdf');

  const npmOnly = filterToolsByContext(sampleTools, { installMethod: 'NPM' });
  assert.equal(npmOnly.length, 1);
  assert.equal(npmOnly[0].id, 'ts-agent-pack');

  const mismatch = filterToolsByContext(sampleTools, { language: 'python', installMethod: 'npm' });
  assert.equal(mismatch.length, 0);
});

test('pickMatchedSubTools：優先挑出命中查詢的子功能摘要且限制上限', () => {
  const picked = pickMatchedSubTools(sampleTools[1], '評估向量資料庫檢索品質', 2);
  assert.equal(picked.length, 2);
  assert.equal(picked[0].name, 'vector-eval');
  assert.ok(picked[0].description.includes('向量資料庫'));

  const fallback = pickMatchedSubTools(sampleTools[1], '', 2);
  assert.equal(fallback.length, 2);
});

test('formatToolForAgent：帶出繁中決策欄位與集合工具子功能摘要', () => {
  const formattedPy = formatToolForAgent(sampleTools[0], { query: 'PDF', score: 0.9 });
  assert.equal(formattedPy.language, 'python');
  assert.equal(formattedPy.installMethod, 'pip');
  assert.ok(formattedPy.useCase.includes('Markdown'));
  assert.deepEqual(formattedPy.negativeConstraints, ['不支援掃描版純圖片 PDF（無內建 OCR）']);
  assert.equal(formattedPy.subToolCount, undefined);

  const formattedPack = formatToolForAgent(sampleTools[1], { query: '評估向量資料庫' });
  assert.equal(formattedPack.subToolCount, 4);
  assert.equal(formattedPack.matchedSubTools[0].name, 'vector-eval');
});
