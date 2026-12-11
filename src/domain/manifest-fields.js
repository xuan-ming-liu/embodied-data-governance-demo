/** Reject coercion and truncation: a successful import must not silently lose data. */
export function manifestText(value, field, max) {
  if (value == null) return '';
  if (typeof value !== 'string') throw new Error(`${field} 字段必须为字符串。`);
  const result = value.trim();
  if (result.length > max) throw new Error(`${field} 字段最多 ${max} 字，未截断输入。`);
  return result;
}

export function manifestTags(value, episodeId) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some(tag => typeof tag !== 'string')) {
    throw new Error(`${episodeId} 的 tags 必须为字符串数组。`);
  }
  const tags = [...new Set(value.map(tag => manifestText(tag, `${episodeId}.tags`, 40)).filter(Boolean))];
  if (tags.length > 20) throw new Error(`${episodeId} 最多 20 个标签，未丢弃输入。`);
  return tags;
}

/** Check the calendar before Date.parse can silently normalize an invalid day. */
export function captureTime(value, episodeId) {
  const match = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  const invalid = () => new Error(`${episodeId} 的 capturedAt 需要有效日期及明确时区（Z 或 ±HH:mm），最多毫秒精度。`);
  if (!match) throw invalid();
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > days[month - 1] || hour > 23 || minute > 59 || second > 59 || !Number.isFinite(Date.parse(value))) {
    throw invalid();
  }
  return new Date(value).toISOString();
}
