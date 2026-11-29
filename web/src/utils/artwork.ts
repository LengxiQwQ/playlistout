/**
 * Client-side display artwork URL optimizer.
 *
 * Keeps canonical high-resolution `coverUrl` untouched in API/export payloads,
 * while requesting appropriately sized thumbnails when rendering small UI artwork
 * (e.g. 38px track rows or 92px playlist covers) to reduce bandwidth and latency
 * on overseas CDNs such as Apple Music / YouTube Music.
 */

function pickAppleBucket(targetSizePx: number): number {
  if (targetSizePx <= 64) return 100;
  if (targetSizePx <= 160) return 200;
  return 400;
}

function pickGeneralBucket(targetSizePx: number): number {
  if (targetSizePx <= 64) return 120;
  if (targetSizePx <= 160) return 240;
  return 480;
}

export function resolveDisplayArtworkUrl(
  coverUrl?: string,
  targetSizePx = 120,
): string | undefined {
  if (!coverUrl || typeof coverUrl !== 'string') return undefined;
  const trimmed = coverUrl.trim();
  if (!trimmed) return undefined;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();

    // Apple Music CDN (*.mzstatic.com): replace /{w}x{h}{crop}.{ext} with pre-cached smaller size
    if (host === 'mzstatic.com' || host.endsWith('.mzstatic.com')) {
      const bucket = pickAppleBucket(targetSizePx);
      const nextPath = parsed.pathname.replace(
        /\/(\d+)x(\d+)([a-z]*)\.(jpe?g|png|webp)$/i,
        (_, _w, _h, crop, ext) => `/${bucket}x${bucket}${crop || 'bb'}.${ext}`,
      );
      if (nextPath !== parsed.pathname) {
        parsed.pathname = nextPath;
        return parsed.toString();
      }
    }

    // YouTube / Google CDN (*.googleusercontent.com, *.ggpht.com): shrink =w...-h... or =s... suffix
    if (
      host === 'googleusercontent.com' ||
      host.endsWith('.googleusercontent.com') ||
      host === 'ggpht.com' ||
      host.endsWith('.ggpht.com')
    ) {
      const bucket = pickGeneralBucket(targetSizePx);
      const nextUrl = trimmed
        .replace(/=w\d+-h\d+[^&\s]*/i, `=w${bucket}-h${bucket}-l90-rj`)
        .replace(/=s\d+[^&\s]*/i, `=s${bucket}-c`);
      return nextUrl;
    }

    // NetEase Cloud Music (*.music.126.net): append ?param=WxH if absent
    if (host.endsWith('.music.126.net') && !parsed.searchParams.has('param')) {
      const bucket = pickGeneralBucket(targetSizePx);
      parsed.searchParams.set('param', `${bucket}y${bucket}`);
      return parsed.toString();
    }

    // QQ Music album covers (y.gtimg.cn/music/photo_new/T002R300x300M000...)
    if (host === 'y.gtimg.cn' && targetSizePx <= 64) {
      const nextPath = parsed.pathname.replace(/T002R\d+x\d+M000/i, 'T002R150x150M000');
      if (nextPath !== parsed.pathname) {
        parsed.pathname = nextPath;
        return parsed.toString();
      }
    }
  } catch {
    return trimmed;
  }

  return trimmed;
}

/**
 * Returns an ordered list of unique candidate URLs to try for display:
 * [optimizedThumbnailUrl, originalCoverUrl].
 */
export function buildArtworkCandidates(
  coverUrl?: string,
  targetSizePx = 120,
): string[] {
  if (!coverUrl || !coverUrl.trim()) return [];
  const original = coverUrl.trim();
  const optimized = resolveDisplayArtworkUrl(original, targetSizePx);
  if (!optimized || optimized === original) {
    return [original];
  }
  return [optimized, original];
}
