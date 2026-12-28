const YOUTUBE_HOSTS = new Set([
  'music.youtube.com',
  'www.youtube.com',
  'youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

const EXPLICIT_YT_PLAYLIST_ID_RE = /^(?:PL|RD|OLAK5uy_|VL|UU|LL|FL)[A-Za-z0-9_-]{10,}$/;

function extractYoutubeListFromUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase();
    if (!YOUTUBE_HOSTS.has(host)) return null;
    const listId = url.searchParams.get('list');
    if (listId && isValidPlaylistId(listId)) {
      return listId;
    }
  } catch {
    return null;
  }
  return null;
}

export function ytmusicId(input: string): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. 完整 URL 严格校验 YouTube 域名，绝不误吞其它平台的 ?list= 参数
  if (/^https?:\/\//i.test(trimmed)) {
    const directUrlMatch = trimmed.match(/^https?:\/\/[^\s"'<>`()（）\[\]{}]+$/i);
    if (directUrlMatch) {
      return extractYoutubeListFromUrl(trimmed);
    }
  }

  // 2. 混合分享文案中提取的 URL：必须先验证 YouTube 域名再取 list=
  const embeddedUrlMatch = trimmed.match(/https?:\/\/[^\s\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef"'<>`()（）\[\]{}]+/i);
  if (embeddedUrlMatch) {
    return extractYoutubeListFromUrl(embeddedUrlMatch[0].replace(/[.,;:!?，。！？@]+$/, ''));
  }

  // 3. 无协议头的 YouTube 域名链接（如 music.youtube.com/playlist?list=PL...）
  const bareDomainMatch = trimmed.match(
    /(?:^|[^\w.-])((?:music\.|www\.|m\.)?youtube\.com|youtu\.be)\/[^\s\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef"'<>`()（）\[\]{}]+/i,
  );
  if (bareDomainMatch) {
    return extractYoutubeListFromUrl(`https://${bareDomainMatch[0].replace(/^[^\w.-]+/, '')}`);
  }

  // 4. 裸歌单 ID：仅匹配明确 YouTube 歌单前缀，绝不使用宽泛无前缀通配
  if (isValidPlaylistId(trimmed)) {
    return trimmed;
  }

  return null;
}

function isValidPlaylistId(id: string): boolean {
  if (!id || typeof id !== 'string') return false;
  return EXPLICIT_YT_PLAYLIST_ID_RE.test(id);
}
