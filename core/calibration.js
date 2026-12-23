/**
 * core/calibration.js — 信心分數的實測命中率（2026-12-23）
 *
 * 為什麼存在
 * ──────────
 * 融合引擎回傳的 `confidence` 與 `decision` 在評測集上分得出對錯，在真實專案上幾乎分不出來：
 *   - 評測集（327 題，引擎曾反覆依它調整 → 樣本內）：信心 ≥ 0.35 的首選 82% 正確。
 *   - 真實專案實測兩輪（docs/field-test-2026-12-23.md，50 步 → 樣本外）：同一區間只有 5／14 正確，
 *     而且 7 個庫缺步驟也落在這一區；第二輪甚至是 0／3，信心反而比 < 0.30 區間更不可靠。
 * 用戶決定（2026-12-23）：先不改決策邏輯（任何改法只在評測集上有效），
 * 改為把兩組實測命中率直接附在輸出上，讓 agent 知道標籤不能盡信；等收集更多樣本外資料再校準。
 *
 * 更新方式：新增實測後改寫 MEASURED，並在 HANDOFF 記錄資料來源。
 * 純資料＋純函式，零 I/O。
 */

/** 信心區間（左閉右開）。區間刻意只切三段：樣本外資料太少，切細沒有意義。 */
export const MEASURED = {
  measuredAt: '2026-12-23',
  bands: [
    {
      label: '< 0.30', min: 0, max: 0.30,
      eval: { hit1: 63, n: 173, emptySetHere: 14 },
      field: { hit1: 6, n: 14, gapsHere: 12 },
    },
    {
      label: '0.30–0.35', min: 0.30, max: 0.35,
      eval: { hit1: 18, n: 35, emptySetHere: 2 },
      field: { hit1: 3, n: 3, gapsHere: 0 },
    },
    {
      label: '≥ 0.35', min: 0.35, max: Infinity,
      eval: { hit1: 84, n: 103, emptySetHere: 0 },
      field: { hit1: 5, n: 14, gapsHere: 7 },
    },
  ],
  sources: {
    eval: '評測集 v1.7.1（樣本內：引擎曾依它調整）；2026-12-23 重掃 38 個技能集合並加入罕見中文 bigram 規則後重量',
    field: '真實專案實測兩輪 11 案 50 步（樣本外，docs/field-test-2026-12-23.md）；量於重掃前，重掃後有 8 步首選改變，未重新分段',
  },
};

function pct(hit, n) {
  return n ? Math.round((100 * hit) / n) : null;
}

/**
 * 依信心分數回傳實測命中率說明。
 *
 * @param {number|null|undefined} confidence
 * @returns {{band: string, evalHit1: string, fieldHit1: string, note: string} | null}
 */
export function describeConfidence(confidence) {
  if (typeof confidence !== 'number' || Number.isNaN(confidence)) return null;
  const b = MEASURED.bands.find((x) => confidence >= x.min && confidence < x.max);
  if (!b) return null;
  const e = `${b.eval.hit1}/${b.eval.n}（${pct(b.eval.hit1, b.eval.n)}%）`;
  const f = `${b.field.hit1}/${b.field.n}`;
  const gaps = b.field.gapsHere ? `；另有 ${b.field.gapsHere} 個庫缺步驟落在此區` : '';
  return {
    band: b.label,
    evalHit1: e,
    fieldHit1: f,
    note: `信心 ${b.label} 的首選實測正確率：評測集 ${e}（樣本內，偏樂觀）；` +
      `真實專案 ${f}${gaps}（樣本外，樣本少）。信心與標籤不能代替判斷，請讀說明覆核。`,
  };
}
