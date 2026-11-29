/**
 * Formats duration in milliseconds to mm:ss string.
 */
export function formatDuration(ms?: number): string {
  if (ms === undefined || ms === null || isNaN(ms) || ms <= 0) {
    return '—';
  }
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/**
 * Formats total playlist duration in milliseconds into a compact human-readable string.
 */
export function formatTotalDuration(ms: number, language: string = 'zh-CN'): string {
  if (!ms || isNaN(ms) || ms <= 0) {
    return language === 'zh-CN' ? '0分钟' : '0m';
  }
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (language === 'zh-CN') {
    if (hours > 0) {
      return minutes > 0 ? `${hours}小时${minutes}分` : `${hours}小时`;
    }
    return `${Math.max(1, minutes)}分钟`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${Math.max(1, minutes)}m`;
}
