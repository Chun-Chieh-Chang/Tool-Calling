import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSubToolIndex, subToolTokenize, RARE_CJK_DF } from '../core/subtool-index.js';
import { agentRetrieve } from '../core/agent-retrieval.js';

test('subToolTokenize：中英混合斷詞、連字號拆細與功能詞過濾', () => {
  const tokens = subToolTokenize('使用 oracle-to-postgres 工具進行資料庫遷移');
  assert.ok(tokens.includes('oracle-to-postgres'));
  assert.ok(tokens.includes('oracle'));
  assert.ok(tokens.includes('postgres'));
  assert.ok(tokens.includes('資料'));
  assert.ok(tokens.includes('料庫'));
  assert.ok(!tokens.includes('的工'), '不應包含功能詞 bigram');
});

test('subtool-index：有效覆蓋率需扣掉專用工具基準', () => {
  const tools = [
    {
      id: 'dedicated-cad',
      name: 'Dedicated CAD',
      category: '3D工程繪圖',
      language: 'python',
      status: 'active',
      triggers: ['cadquery', '3d cad'],
      capabilities: ['參數化 3D CAD 齒輪建模', '齒輪繪圖與工程匯出'],
      description: '參數化 3D CAD 腳本框架',
      description_zh: '參數化 3D CAD 腳本框架，支援齒輪與機械零件建模',
      useCase: '製作 3D 齒輪模型',
      install: { method: 'pip' },
    },
    {
      id: 'mega-collection',
      name: 'Mega Collection',
      category: '開發工具',
      language: 'other',
      status: 'active',
      triggers: ['mega skills'],
      capabilities: ['通用技能集合'],
      description: '各種開發技能集合',
      description_zh: '涵蓋多種工程與分析技能的集合',
      useCase: '多領域任務',
      install: { method: 'git' },
      subTools: [
        {
          name: 'cad-helper',
          description: 'CAD helper',
          description_zh: '參數化 3D CAD 齒輪建模輔助',
        },
        {
          name: 'vector-eval',
          description: 'Vector DB Evaluation',
          description_zh: '專門評估向量資料庫檢索品質與召回率指標',
        },
      ],
    },
  ];

  const idx = buildSubToolIndex(tools);
  const qCad = idx.prepareQuery('參數化 3D CAD 齒輪建模');
  const dedicatedCad = idx.bestDedicatedCoverage(qCad.tokens, qCad.norm);
  const collectionCad = idx.coverageOf('mega-collection', qCad.tokens, qCad.norm, 2);
  assert.ok(dedicatedCad > 0.5, '專用工具應覆蓋此查詢');
  assert.equal(Math.max(0, collectionCad - dedicatedCad), 0, '專用工具已覆蓋時集合有效覆蓋率應為 0');

  const qVec = idx.prepareQuery('評估向量資料庫檢索品質');
  const dedicatedVec = idx.bestDedicatedCoverage(qVec.tokens, qVec.norm);
  const collectionVec = idx.coverageOf('mega-collection', qVec.tokens, qVec.norm, 2);
  assert.ok(collectionVec - dedicatedVec > 0.5, '專用工具未覆蓋時集合應取得高有效覆蓋率');
});

test('subtool-index：單詞巧合防禦（minHits >= 2）', () => {
  const tools = [
    {
      id: 'skill-pack',
      name: 'Skill Pack',
      category: 'AI 代理',
      language: 'other',
      status: 'active',
      triggers: ['skill pack'],
      capabilities: ['技能包'],
      description: '技能包',
      useCase: '多領域技能',
      install: { method: 'git' },
      subTools: [
        {
          name: 'meeting-scheduler',
          description: 'Schedule meetings',
          description_zh: '自動預約會議室與行事曆排程',
        },
      ],
    },
  ];

  const idx = buildSubToolIndex(tools);
  const q = idx.prepareQuery('預約牙醫洗牙');
  const singleHitCov = idx.coverageOf('skill-pack', q.tokens, q.norm, 1);
  const guardedCov = idx.coverageOf('skill-pack', q.tokens, q.norm, 2);
  assert.ok(singleHitCov > 0, '未設防禦時單詞「預約」會產生覆蓋率');
  assert.equal(guardedCov, 0, 'minHits=2 時單詞巧合必須歸零');
});

test('agentRetrieve：整合 subtool-index 後可正確召回子功能對應的集合工具', () => {
  const tools = [
    {
      id: 'unrelated-tool',
      name: 'Unrelated Tool',
      category: '開發工具',
      language: 'python',
      status: 'active',
      triggers: ['lint code'],
      capabilities: ['程式碼靜態檢查'],
      description: 'Code linter',
      useCase: '檢查語法錯誤',
      install: { method: 'pip' },
    },
    {
      id: 'collection-pack',
      name: 'Collection Pack',
      category: 'AI 代理',
      language: 'other',
      status: 'active',
      triggers: ['collection pack'],
      capabilities: ['多領域技能集合'],
      description: 'Multi-domain skill pack',
      useCase: '多領域自動化任務',
      install: { method: 'git' },
      subTools: [
        {
          name: 'vector-bench',
          description: 'Vector benchmark',
          description_zh: '專門評估向量資料庫檢索品質與召回率指標的工具',
        },
      ],
    },
  ];

  const res = agentRetrieve(tools, '我要評估向量資料庫的檢索品質', { topK: 2, wiki: null });
  assert.equal(res.topK[0]?.id, 'collection-pack');
  assert.ok(res.topK[0].confidence >= 0.35, `期望高置信度，實得 ${res.topK[0].confidence}`);
});

// ── 2026-12-22 評測 c28：一個複合詞拆出的重疊 bigram 不應湊滿 minHits ──────────────
// 「音樂播放程式」與子功能「音樂播放清單」共用 音樂／樂播／播放 三個 bigram，
// 舊版逐 token 計數 → 3 hits ≥ minHits=2 → 有效覆蓋率 0.48 → agent 判 high-confidence。
const playlistTools = () => ([
  {
    id: 'plain-tool', name: 'Plain Tool', category: '開發工具', language: 'other', status: 'active',
    triggers: ['plain'], capabilities: ['終端機多工'], description: 'terminal helper',
    description_zh: '終端機多工管理', useCase: '終端機', install: { method: 'git' },
  },
  {
    id: 'media-collection', name: 'Media Collection', category: '開發工具', language: 'other', status: 'active',
    triggers: ['media skills'], capabilities: [], description: 'media skills', description_zh: '媒體技能集合',
    useCase: '媒體', install: { method: 'git' },
    subTools: [{ name: 'music-playlist', description: 'playlist', description_zh: '產生音樂播放清單' }],
  },
]);

test('subtool-index：傳入 prev 時，相鄰重疊 bigram 併成一個證據計 hits', () => {
  const idx = buildSubToolIndex(playlistTools());
  const q = idx.prepareQuery('用 Rust 寫的音樂播放程式，要很輕量那種');
  assert.ok(idx.coverageOf('media-collection', q.tokens, q.norm, 2) > 0, '舊計數（無 prev）：3 個重疊 bigram 仍算 3 hits');
  assert.equal(idx.coverageOf('media-collection', q.tokens, q.norm, 2, q.prev), 0, '併串後只有 1 個證據，不足 minHits=2');
});

test('subtool-index：不相鄰的兩個詞仍算兩個證據', () => {
  const tools = playlistTools();
  tools[1].subTools[0].description_zh = '音樂資料整理與程式化輸出';
  const idx = buildSubToolIndex(tools);
  const q = idx.prepareQuery('音樂播放程式');
  // 命中 音樂、程式（中間的 樂播／播放／放程 未命中）→ 兩串
  assert.ok(idx.coverageOf('media-collection', q.tokens, q.norm, 2, q.prev) > 0);
});

test('agent：單一複合詞撐起的子功能覆蓋率只參與排序，不宣稱 high-confidence', () => {
  const r = agentRetrieve(playlistTools(), '用 Rust 寫的音樂播放程式，要很輕量那種', { topK: 3, wiki: null });
  assert.notEqual(r.decision, 'high-confidence', `實際：${r.decision}（top1=${r.topK[0]?.id}）`);
});

test('subToolTokenize：數量詞 bigram（一個／一些…）視為功能詞，但不誤傷 統一／個人', () => {
  const tokens = subToolTokenize('把一個 node.js 服務部署上去，要一些統一的個人設定');
  assert.ok(!tokens.includes('一個'), '「一個」不應進入查詢 token（e05：曾以 IDF 5.48 撐起專用工具基準）');
  assert.ok(!tokens.includes('一些'));
  assert.ok(tokens.includes('統一'), '「統一」是實詞，不應被濾掉');
  assert.ok(tokens.includes('個人'), '「個人」是實詞，不應被濾掉');
});

test('subtool-index：只出現在極少數文件的中文 bigram 視同未見過，英文罕見詞照常加權', () => {
  // 「程式套件」會切出跨詞界的碎片「式套」；只要一份文件剛好含它，IDF 就會跳到最高
  const filler = Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, description: `tool number ${i} for general use 一般用途` }));
  const tools = [
    ...filler,
    { id: 'coll', name: 'Coll', subTools: [{ name: 'Apk', description: 'Analyze Android malware with apktool 分析惡意程式' }] },
    { id: 'other', name: 'Other', description: '這是一個程式套件管理工具' },
  ];
  const idx = buildSubToolIndex(tools);
  assert.equal(RARE_CJK_DF, 3);
  assert.equal(idx.idf.get('式套'), undefined, '罕見中文 bigram 不可拿到高權重');
  assert.ok(idx.idf.get('apktool') > 1, '英文罕見詞仍是強證據');
  // 查詢含跨詞界碎片時，集合的覆蓋率不被它拖垮
  const q = idx.prepareQuery('用 apktool 分析 Android 惡意程式套件');
  assert.ok(idx.coverageOf('coll', q.tokens, q.norm) > 0.8);
});
