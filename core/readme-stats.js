/**
 * 把 README 中宣稱「目前工具總數」的標記改成實際值（純函式，供 check-doc-stats --fix 使用）。
 * 只動下列固定句型，避免誤改評測表等其他數字；日期只改緊跟在工具數同一行的「截至」。
 */
const COUNT_MARKERS = [
  /\d+(?= 個頂尖開源)/,
  /(?<=整合 )\d+(?= 個 AI 工具與技能)/,
  /(?<=tools\.json\s+# )\d+(?= 工具)/,
  /(?<=Tool-Calling v[\d.]+ - )\d+(?= 個工具)/
];

export function syncReadmeStats(readme, count, date) {
  return readme.split('\n').map((line) => {
    const marker = COUNT_MARKERS.find((re) => re.test(line));
    if (!marker) return line;
    const updated = line.replace(marker, String(count));
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? updated.replace(/(?<=截至 )\d{4}-\d{2}-\d{2}/, date) : updated;
  }).join('\n');
}
