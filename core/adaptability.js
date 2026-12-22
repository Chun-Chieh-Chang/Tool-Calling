/**
 * adaptability.js — 「可改造候選」評估（純函式、零 import）
 *
 * 背景（2026-12-22 使用者裁決，五顧問審查後全採預設）
 * ──────────────────────────────────────────────────
 * 不是現成可用、但修訂後可用的工具也應列入候選。裁決：
 *   - 四類改造都算：參考實作／設定或外掛擴充／fork 改原始碼／組合補缺
 *   - **agent 執行時判斷**改造方式與成本；系統只提供事實與前提判定
 *   - 在候選內加標記，不另列名單
 *
 * 系統能「確定地」回答的只有前提：能不能合法改（授權）、改了之後誰維護（活躍度）。
 * 「改哪裡、改多少」需要讀程式碼與需求，屬 agent 判斷——這裡不假裝知道，
 * 只把要回答的問題列給 agent（questions），避免把推論包裝成事實。
 *
 * 授權分類依 SPDX 識別碼（來源：repoMeta.license，由 sync-daemon 每週刷新）：
 *   permissive        MIT／Apache-2.0／BSD／ISC／Unlicense／CC0 等：保留聲明即可改
 *   weak-copyleft     LGPL／MPL／EPL：改動該元件本身的部分需開源
 *   strong-copyleft   GPL：散布衍生作品需整體以 GPL 開源
 *   network-copyleft  AGPL：連「只提供網路服務」也需開源
 *   content           CC-BY／CC-BY-SA／ODbL 等內容或資料授權：程式碼重用需逐案確認
 *   none              無授權檔：預設保留所有權利，只能參考思路，不可複製程式碼
 *   unknown           NOASSERTION 或尚無 repoMeta：需人工看授權檔
 */

const PERMISSIVE = new Set([
  'MIT', 'MIT-0', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Unlicense',
  'CC0-1.0', 'Zlib', 'BSL-1.0', 'UPL-1.0', 'WTFPL', 'PSF-2.0', 'Python-2.0',
]);
const WEAK_COPYLEFT = new Set(['LGPL-2.1', 'LGPL-3.0', 'MPL-2.0', 'EPL-1.0', 'EPL-2.0']);
const STRONG_COPYLEFT = new Set(['GPL-2.0', 'GPL-3.0']);
const NETWORK_COPYLEFT = new Set(['AGPL-3.0']);
const CONTENT = /^(CC-BY|ODbL|ODC-|CDLA-|OFL-)/;

/** 授權分類與義務說明。 */
export function classifyLicense(spdx) {
  if (spdx === null) {
    return { class: 'none', modifiable: false, obligation: '無授權檔：預設保留所有權利，只能參考思路，不可複製程式碼' };
  }
  if (typeof spdx !== 'string' || spdx === 'NOASSERTION') {
    return { class: 'unknown', modifiable: null, obligation: '授權無法自動判定：改造前需人工查看授權檔' };
  }
  if (PERMISSIVE.has(spdx)) {
    return { class: 'permissive', modifiable: true, obligation: `${spdx}：保留版權與授權聲明即可修改、商用` };
  }
  if (WEAK_COPYLEFT.has(spdx)) {
    return { class: 'weak-copyleft', modifiable: true, obligation: `${spdx}：修改該元件本身的部分需以相同授權開源；作為獨立相依使用通常不受影響` };
  }
  if (STRONG_COPYLEFT.has(spdx)) {
    return { class: 'strong-copyleft', modifiable: true, obligation: `${spdx}：散布衍生作品需整體以 GPL 開源；閉源產品不可直接併入` };
  }
  if (NETWORK_COPYLEFT.has(spdx)) {
    return { class: 'network-copyleft', modifiable: true, obligation: `${spdx}：即使只以網路服務提供，修改後也需開源；SaaS 用途需特別評估` };
  }
  if (CONTENT.test(spdx)) {
    const nc = /-NC/.test(spdx) ? '；含 NC 條款不可商用' : '';
    return { class: 'content', modifiable: null, obligation: `${spdx}：內容／資料授權，程式碼重用需逐案確認${nc}` };
  }
  return { class: 'unknown', modifiable: null, obligation: `${spdx}：未收錄的授權，改造前需人工確認條款` };
}

/** 維護狀態：以最後推送時間為代理指標。 */
export function classifyMaintenance(repoMeta, now = Date.now()) {
  if (!repoMeta) return { class: 'unknown', label: '無倉庫資料' };
  if (repoMeta.archived) return { class: 'archived', label: '上游已封存（不會再更新，改造後需自行維護）' };
  const t = Date.parse(repoMeta.pushedAt);
  if (Number.isNaN(t)) return { class: 'unknown', label: '無最後推送時間' };
  const days = Math.floor((now - t) / 86400000);
  if (days <= 90) return { class: 'active', label: `活躍（${days} 天前有推送）`, days };
  if (days <= 365) return { class: 'slow', label: `更新趨緩（${days} 天前有推送）`, days };
  return { class: 'stale', label: `長期未更新（${days} 天前有推送，改造後可能需自行維護）`, days };
}

const LICENSE_CLASS_LABEL = {
  permissive: '寬鬆授權',
  'weak-copyleft': '弱 copyleft',
  'strong-copyleft': 'GPL 類',
  'network-copyleft': 'AGPL 類',
  content: '內容授權',
  none: '無授權檔',
  unknown: '授權待確認',
};
const MAINTENANCE_SHORT = {
  active: '活躍',
  slow: '更新趨緩',
  stale: '長期未更新',
  archived: '已封存',
  unknown: '維護狀態不明',
};

/**
 * 授權與維護的顯示摘要（解說、搜尋結果、工具卡共用，確保四處文字一致）。
 *
 * caution：值得使用者在選用前多看一眼——無授權檔、需開源的強 copyleft、
 * 已封存或長期未更新。只是提醒，不代表不能用。
 *
 * @param {object} tool
 * @param {{now?: number}} [options]
 * @returns {object|null} 尚無 repoMeta（例如非 GitHub 工具或尚未同步）時回 null，不編造
 */
export function summarizeRepo(tool, options = {}) {
  const meta = tool && tool.repoMeta ? tool.repoMeta : null;
  if (!meta) return null;
  const lic = classifyLicense(meta.license);
  const mnt = classifyMaintenance(meta, options.now);
  const spdx = typeof meta.license === 'string' && meta.license !== 'NOASSERTION' ? meta.license : null;
  const licenseShort = spdx || LICENSE_CLASS_LABEL[lic.class];
  return {
    license: meta.license ?? null,
    licenseClass: lic.class,
    licenseShort,
    obligation: lic.obligation,
    maintenance: mnt.class,
    maintenanceShort: MAINTENANCE_SHORT[mnt.class],
    maintenanceLabel: mnt.label,
    caution: ['none', 'strong-copyleft', 'network-copyleft'].includes(lic.class)
      || ['archived', 'stale'].includes(mnt.class),
    checkedAt: meta.checkedAt || null,
  };
}

/** 改造方式（四類，裁決範圍）。順序＝一般成本由低到高。 */
export const ADAPTATION_KINDS = [
  { key: 'configure', label: '設定或外掛擴充' },
  { key: 'compose', label: '組合補缺（與其他工具或套件串接）' },
  { key: 'reference', label: '參考實作（抽取模組或借鏡做法）' },
  { key: 'fork', label: 'fork 改原始碼' },
];

/**
 * 評估單一候選的可改造性。
 *
 * verdict：
 *   'adaptable'       授權允許修改 → 可列為可改造候選（agent 再判斷方式與成本）
 *   'reference-only'  無授權檔 → 只能參考思路（等同只剩「參考實作」的思路層面）
 *   'check-license'   授權未知或屬內容授權 → 改造前需人工確認
 *
 * @param {object} tool 完整工具物件（需 repoMeta）
 * @param {{now?: number}} [options]
 */
export function assessAdaptability(tool, options = {}) {
  const meta = tool && tool.repoMeta ? tool.repoMeta : null;
  const license = classifyLicense(meta ? meta.license : undefined);
  const maintenance = classifyMaintenance(meta, options.now);
  let verdict;
  let kinds;
  if (license.modifiable === true) {
    verdict = 'adaptable';
    kinds = ADAPTATION_KINDS.map((k) => k.key);
  } else if (license.modifiable === false) {
    verdict = 'reference-only';
    kinds = ['reference'];
  } else {
    verdict = 'check-license';
    kinds = [];
  }
  return {
    verdict,
    license: { spdx: meta ? meta.license : null, class: license.class, obligation: license.obligation },
    maintenance,
    allowedKinds: kinds,
    // 系統無法確定的部分，明列給 agent 回答——不以推論冒充事實
    questions: verdict === 'check-license'
      ? ['授權條款是否允許你的用途（修改、散布、商用）？']
      : [
        '這一步缺的是什麼？缺口在工具的邊緣功能，還是違反它的核心設計（禁用場景）？',
        '選哪一種改造方式？預估改動規模多大？',
        '改造成本是否低於改用一般套件或官方 SDK？不是就不要改。',
      ],
  };
}
