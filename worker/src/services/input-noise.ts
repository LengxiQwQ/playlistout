/**
 * Input classification guards for telemetry & auto-feedback hygiene.
 * Prevents plain non-playlist text, self-origin URLs, and obvious single-track/homepage
 * URLs from polluting resolve_failure counters or the maintainer parse_feedback queue.
 */

const SELF_ORIGIN_HOST_REGEX =
  /(?:^|\.)playlistout\.com$|^playlistout\.lengxiqwq\.com$|^playlistout\.pages\.dev$|^lengxiqwq\.github\.io$/i;

const KNOWN_MUSIC_DOMAIN_REGEX =
  /(?:y\.qq\.com|music\.qq\.com|music\.163\.com|y\.music\.163\.com|163cn\.tv|kugou\.com|qishui\.douyin\.com|music\.douyin\.com|qishui\.com|kuwo\.cn|migu\.cn|open\.spotify\.com|spotify\.link|spoti\.fi|music\.apple\.com|youtube\.com|youtu\.be)/i;

const KNOWN_PLAYLIST_TOKEN_REGEX =
  /(?:gcid_[a-zA-Z0-9]+|src_cid=[a-zA-Z0-9]+|collection_\d+_\d+_\d+_\d+|kugou_cloudlist_\d+|special\/single\/\d+|global_specialid=|^(?:PL|RD|OLAK5uy_|VL)[A-Za-z0-9_-]{10,}$)/i;

function extractCandidateHttpUrl(rawInput: string): string | null {
  const match = rawInput.match(/https?:\/\/[^\s\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef"'<>`()\[\]{}]+/i);
  return match ? match[0].replace(/[.,;:!?，。！？@]+$/, '') : null;
}

/**
 * Returns true if the input is an HTTP(S) URL pointing to PlaylistOut itself.
 */
export function isSelfOriginInputUrl(rawInput: string): boolean {
  const candidate = extractCandidateHttpUrl(rawInput) || rawInput.trim();
  if (!/^https?:\/\//i.test(candidate)) return false;
  try {
    const parsed = new URL(candidate);
    return SELF_ORIGIN_HOST_REGEX.test(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Returns true when non-empty input is plain text / gibberish (neither a URL,
 * nor a known music domain, nor a numeric ID, nor a known playlist identifier).
 * Empty/whitespace-only inputs return false so explicit empty-parameter API checks keep working.
 */
export function isPlainNonPlaylistNoise(rawInput: string): boolean {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return false;
  if (/^\d{4,20}$/.test(trimmed)) return false;
  if (/https?:\/\//i.test(trimmed)) return false;
  if (KNOWN_MUSIC_DOMAIN_REGEX.test(trimmed)) return false;
  if (KNOWN_PLAYLIST_TOKEN_REGEX.test(trimmed)) return false;
  return true;
}

/**
 * Returns true when a supported music platform URL clearly points to a non-playlist page
 * (bare root homepage, single track, album, artist, or unsupported activity page).
 */
export function isKnownNonPlaylistMusicUrl(rawInput: string): boolean {
  const candidate = extractCandidateHttpUrl(rawInput);
  if (!candidate) return false;
  try {
    const normalized = candidate.replace(/#\/?/, '/');
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    if (!KNOWN_MUSIC_DOMAIN_REGEX.test(host)) return false;

    const pathAndQuery = `${parsed.pathname}${parsed.search}`.toLowerCase();
    if (
      host === 'activity.kugou.com' &&
      /\/share\/v-/i.test(parsed.pathname) &&
      !/(?:global_specialid=|collection_\d+|gcid_|src_cid=|listid=|[?&](?:uid|userid)=\d+)/i.test(pathAndQuery)
    ) {
      return true;
    }

    // Kugou single-track share, empty /songlist/ root, or special.html channel page
    if (host.endsWith('kugou.com')) {
      if (
        /\/share\/song\.html$/i.test(parsed.pathname) ||
        parsed.searchParams.get('action') === 'single' ||
        (/^\/songlist\/?$/i.test(parsed.pathname) && !parsed.search) ||
        /\/yy\/html\/special\.html$/i.test(parsed.pathname)
      ) {
        return true;
      }
    }

    // QQ Music listen-together single song or album share pages
    if (host.endsWith('qq.com')) {
      if (
        /\/listen_together\//i.test(parsed.pathname) ||
        /\/details\/album\.html$/i.test(parsed.pathname)
      ) {
        return true;
      }
    }

    // Kuwo sub-brand / non-playlist pages (Bodian Music, Douban FM, /yinyue/ single tracks)
    if (host.endsWith('kuwo.cn')) {
      if (
        host === 'doubanfm.kuwo.cn' ||
        /\/m\/bodian(?:\/|$)/i.test(parsed.pathname) ||
        /^\/yinyue(?:\/|$)/i.test(parsed.pathname)
      ) {
        return true;
      }
    }

    if (
      /(?:fcgi-bin\/u|\b__=|163cn\.tv|t\d?\.kugou\.com|t\.kuwo\.cn|v\.douyin\.com|\/s\/|c\.migu\.cn)/i.test(candidate) ||
      /(?:playlist|songlist|taoge|playsquare|special\/single|global_specialid=|gcid_|src_cid=|listid=|\/profile|\/user|\/portal\/profile)/i.test(
        pathAndQuery,
      ) ||
      (/[?&](?:id|disstid|dissid|tid|playlist_id|playlistid|list|uin|hostuin)=/i.test(pathAndQuery) &&
        !/^\/(?:song|album|artist|singer|mv|dj|program|track)\b/i.test(parsed.pathname))
    ) {
      return false;
    }

    if (parsed.pathname === '/' || parsed.pathname === '') return true;
    if (
      /^(?:\/(?:[a-z]{2}|intl-[a-z-]+))?\/(?:song|songdetail|album|albumdetail|artist|singer|mv|dj|program|track|episode|show|mixsong|play_detail|album_detail|singer_detail|yinyue)(?:\/|$)/i.test(
        parsed.pathname,
      ) ||
      /\/share\/track(?:\/|$)/i.test(parsed.pathname)
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

const RISK_CONTROL_OR_UPSTREAM_PATTERN =
  /(?:risk[_ -]?control|rate[_ -]?limit|too many requests|captcha|verify|waf|blocked|anti[-_]?bot|风控|限流|频繁|验证码|拦截)/i;

/**
 * Determines whether a failed resolve request should be auto-recorded into parse_feedback.
 */
export function isReportableAutoFeedback(
  rawInput: string,
  rawCode: string,
  options?: {
    requestedType?: string;
    isUserProfileConflict?: boolean;
    isMissingPlaylistId?: boolean;
    isNonPlaylistResource?: boolean;
    failureClass?: string;
    errorMessage?: string;
  },
): boolean {
  if (
    options?.failureClass === 'rate_limit' ||
    options?.failureClass === 'upstream' ||
    options?.failureClass === 'auth'
  ) {
    return false;
  }

  if (options?.errorMessage && RISK_CONTROL_OR_UPSTREAM_PATTERN.test(options.errorMessage)) {
    return false;
  }

  const diagnosable = new Set(['INVALID_INPUT', 'UNSUPPORTED_URL', 'PARSE_ERROR', 'INCOMPLETE_PLAYLIST']);
  if (!diagnosable.has(rawCode)) return false;

  const trimmed = (rawInput || '').trim();
  if (!trimmed || /^(?:javascript|data|vbscript):/i.test(trimmed)) return false;

  if (rawCode === 'PARSE_ERROR' || rawCode === 'INCOMPLETE_PLAYLIST') {
    return true;
  }

  if (isPlainNonPlaylistNoise(trimmed) || isSelfOriginInputUrl(trimmed)) {
    return false;
  }

  if (rawCode === 'INVALID_INPUT') {
    if (options?.isUserProfileConflict || options?.isMissingPlaylistId || options?.isNonPlaylistResource) {
      return false;
    }
    if (isKnownNonPlaylistMusicUrl(trimmed)) return false;
  }

  return true;
}
