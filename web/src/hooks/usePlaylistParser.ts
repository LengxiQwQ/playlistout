import { useState, useRef, useCallback, useEffect } from 'react';
import type { ApiResponse, Playlist, UserPlaylistsData, ApiError } from '../api/types';
import {
  type PlatformId,
  type UserPlaylistPlatformId,
  isSupportedPlatform,
  isUserPlaylistPlatform,
} from '../constants/platforms';
import type { SupportedPlatform } from '../utils/platform';
import { validatePlaylistInput } from '../utils/validation';
import { parsePlaylist, fetchUserPlaylists, recordResolveEvent, submitFeedback, clearParseCache } from '../api/client';
import { clearKugouAuth, getKugouAuth } from '../utils/kugouAuth';
import { trackClarityEvent, setClarityTag, classifyPlaylistSize } from '../analytics/clarity';
import { pickLookupFailure } from '../utils/lookupFailure';
import type { DisambiguationItem } from '../components/playlist/DisambiguationModal';

export type AppState = 'idle' | 'loading' | 'success' | 'error';

/**
 * Maps a raw platform string to a supported PlatformId, or returns `fallback`.
 */
export function resolveSinglePlatform(
  platform?: string,
  fallback?: PlatformId,
): PlatformId | undefined {
  return isSupportedPlatform(platform) ? platform : fallback;
}

/**
 * Maps a raw platform string to a user-playlist-capable platform, defaulting to 'qqmusic'.
 */
export function resolveUserPlatform(platform?: string): UserPlaylistPlatformId {
  return isUserPlaylistPlatform(platform) ? platform : 'qqmusic';
}

/**
 * Returns the user-playlist platform for short-link fallback, or null when the
 * short-link platform does not support user homepage fallback.
 */
export function resolveShortLinkUserFallbackPlatform(
  platform?: string,
): UserPlaylistPlatformId | null {
  return isUserPlaylistPlatform(platform) ? platform : null;
}

export interface UsePlaylistParserOptions {
  scrollToTop: () => void;
  scrollToElement: (id: string) => void;
  setCachedChannel: (playlist: Playlist) => void;
  getCachedChannel?: (playlistId: string, channel: string) => Playlist | undefined;
  setViewMode: (mode: 'single' | 'batch') => void;
  openDisambiguation: (candidates: DisambiguationItem[], queryId: string) => void;
  closeDisambiguation: () => void;
  resetDisambiguation: () => void;
  resetViewMode: () => void;
  clearChannelCache: () => void;
  saveScrollPosition?: (pos?: number) => void;
}

export function usePlaylistParser(options: UsePlaylistParserOptions) {
  const {
    scrollToTop,
    scrollToElement,
    setCachedChannel,
    setViewMode,
    openDisambiguation,
    closeDisambiguation,
    resetDisambiguation,
    resetViewMode,
    clearChannelCache,
    saveScrollPosition,
  } = options;

  const [inputUrl, setInputUrl] = useState('');
  const [state, setState] = useState<AppState>('idle');
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [userPlaylists, setUserPlaylists] = useState<UserPlaylistsData | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef<number>(0);
  const inFlightTargetRef = useRef<string | null>(null);
  const lastRetryActionRef = useRef<(() => void) | null>(null);

  // Latest-ref pattern: keep callback identities stable across inputUrl / state / playlist updates
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const inputUrlRef = useRef(inputUrl);
  inputUrlRef.current = inputUrl;
  const stateRef = useRef(state);
  stateRef.current = state;
  const playlistRef = useRef(playlist);
  playlistRef.current = playlist;
  const userPlaylistsRef = useRef(userPlaylists);
  userPlaylistsRef.current = userPlaylists;
  const errorRef = useRef(error);
  errorRef.current = error;
  const feedbackSubmittedRef = useRef(feedbackSubmitted);
  feedbackSubmittedRef.current = feedbackSubmitted;

  /**
   * Cancels the in-flight request (if any) and invalidates its request id, so every
   * pending `await` in that request sees itself as stale and exits without touching state.
   */
  const cancelInFlight = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = null;
    requestIdRef.current++;
    inFlightTargetRef.current = null;
  }, []);

  // Abort any pending network request when the parser owner unmounts
  useEffect(() => {
    return () => {
      cancelInFlight();
    };
  }, [cancelInFlight]);

  const recordClarityParseSuccess = useCallback((platform?: string, trackCount?: number) => {
    if (isSupportedPlatform(platform)) {
      setClarityTag('platform', platform);
    }
    const bucket = classifyPlaylistSize(trackCount);
    if (bucket) {
      setClarityTag('playlist_size_bucket', bucket);
    }
    trackClarityEvent('playlist_parse_success');
  }, []);

  const recordClarityParseFailure = useCallback((platform?: string) => {
    if (isSupportedPlatform(platform)) {
      setClarityTag('platform', platform);
    }
    trackClarityEvent('playlist_parse_failure');
  }, []);

  const applyPlaylistResult = useCallback(
    (
      data: Playlist,
      opts?: {
        platformHint?: string;
        skipScroll?: boolean;
        preserveUserPlaylists?: boolean;
        cacheChannel?: boolean;
      },
    ) => {
      if (data.retrieval?.reason === 'auth_invalid') {
        clearKugouAuth();
      }
      setPlaylist(data);
      if (opts?.cacheChannel !== false) {
        setCachedChannel(data);
      }
      if (!opts?.preserveUserPlaylists) {
        setUserPlaylists(null);
      }
      setViewMode('single');
      setState('success');
      if (!opts?.skipScroll) {
        scrollToElement('result');
      }
      recordClarityParseSuccess(
        data.platform || opts?.platformHint || 'qqmusic',
        data.trackCount ?? data.tracks?.length,
      );
    },
    [setCachedChannel, setViewMode, scrollToElement, recordClarityParseSuccess],
  );

  const applyUserPlaylistsResult = useCallback(
    (data: UserPlaylistsData, platformHint?: string) => {
      setUserPlaylists(data);
      setPlaylist(null);
      setViewMode('batch');
      setState('success');
      scrollToElement('user-playlists');
      recordClarityParseSuccess(data.platform || platformHint || 'qqmusic');
    },
    [setViewMode, scrollToElement, recordClarityParseSuccess],
  );

  const handleParse = useCallback(
    async (
      urlToParse?: string,
      platformHint?: SupportedPlatform,
      modeHint?: 'user' | 'playlist',
      isSample?: boolean,
      channelHint?: 'qishui' | 'douyin',
      skipScroll?: boolean,
      forceRefresh?: boolean,
    ) => {
      const currentInputUrl = inputUrlRef.current;
      const currentPlaylist = playlistRef.current;
      const rawTarget = (urlToParse !== undefined ? urlToParse : (currentInputUrl || currentPlaylist?.sourceUrl || currentPlaylist?.id || '')).trim();

      lastRetryActionRef.current = () => {
        void handleParse(urlToParse, platformHint, modeHint, isSample, channelHint, skipScroll, forceRefresh);
      };

      // 1. Client-side fast validation
      const validation = validatePlaylistInput(rawTarget);
      if (!validation.valid) {
        // A newer (invalid) submission supersedes any request still in flight.
        cancelInFlight();
        setState('error');
        setError({
          code: validation.code || 'INVALID_INPUT',
          message: validation.error || '请输入有效的歌单链接、QQ 号或主页链接。',
          details: validation.reason ? { reason: validation.reason } : undefined,
        });
        return;
      }

      const targetUrl = validation.cleanedInput || rawTarget;
      if (urlToParse === undefined && targetUrl !== currentInputUrl) {
        setInputUrl(targetUrl);
      }

      const inFlightKey = [
        targetUrl,
        platformHint || '',
        modeHint || '',
        channelHint || '',
      ].join('|');

      // Prevent duplicate concurrent requests for the same target & platform/mode/channel if already loading
      if (stateRef.current === 'loading' && inFlightTargetRef.current === inFlightKey && !forceRefresh) {
        return;
      }

      // 2. Cancel any pending in-flight request to prevent race conditions
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const currentRequestId = ++requestIdRef.current;
      inFlightTargetRef.current = inFlightKey;
      // True once this request was superseded (newer request / reset) or aborted.
      const isStale = () => requestIdRef.current !== currentRequestId || controller.signal.aborted;

      setState('loading');
      setError(null);
      setFeedbackSubmitted(false);

      // Smoothly bring user to top so loading animation in SearchNote is visible
      if (!skipScroll && typeof window !== 'undefined' && typeof window.scrollY === 'number' && window.scrollY > 80) {
        scrollToTop();
      }

      try {
        // Fast path for explicit user batch mode
        if (modeHint === 'user') {
          const platform = resolveUserPlatform(platformHint);
          if (platform === 'kugou' && !getKugouAuth()) {
            setState('error');
            setError({
              code: 'FORBIDDEN',
              message: '酷狗音乐批量导出需要先扫码连接酷狗账号。请点击下方「立即扫码连接」登录后重试。',
              details: { authRequired: true, platform: 'kugou' },
            });
            recordClarityParseFailure('kugou');
            return;
          }
          const targetInput = validation.extractedUin || targetUrl;
          const res = await fetchUserPlaylists(targetInput, controller.signal, platform);
          if (isStale()) return;

          if (res.success) {
            applyUserPlaylistsResult(res.data, platform);
          } else {
            setError(res.error);
            setState('error');
            recordClarityParseFailure(platform);
          }
          return;
        }

        // Fast path for explicit single playlist mode
        if (modeHint === 'playlist') {
          const platform: SupportedPlatform | undefined = platformHint;
          const res = channelHint
            ? await parsePlaylist(targetUrl, controller.signal, platform, undefined, isSample, channelHint, undefined, forceRefresh)
            : forceRefresh
            ? await parsePlaylist(targetUrl, controller.signal, platform, undefined, isSample, undefined, undefined, true)
            : await parsePlaylist(targetUrl, controller.signal, platform, undefined, isSample);
          if (isStale()) return;

          if (res.success) {
            applyPlaylistResult(res.data, { platformHint: platform, skipScroll });
          } else {
            setError(res.error);
            setState('error');
            recordClarityParseFailure(platform || 'qqmusic');
          }
          return;
        }

        // Case A: User profile URL -> Fetch user playlists directly
        if (validation.kind === 'user_profile_url') {
          const targetInput = validation.extractedUin || targetUrl;
          const platform = resolveUserPlatform(validation.platform);
          if (platform === 'kugou' && !getKugouAuth()) {
            setState('error');
            setError({
              code: 'FORBIDDEN',
              message: '酷狗音乐批量导出需要先扫码连接酷狗账号。请点击下方「立即扫码连接」登录后重试。',
              details: { authRequired: true, platform: 'kugou' },
            });
            recordClarityParseFailure('kugou');
            return;
          }
          const res = await fetchUserPlaylists(targetInput, controller.signal, platform);
          if (isStale()) return;

          if (res.success) {
            applyUserPlaylistsResult(res.data, platform);
          } else {
            setError(res.error);
            setState('error');
            recordClarityParseFailure(platform);
          }
          return;
        }

        // Case B: Short link -> Try single playlist first, fallback to user profile (qqmusic/netease/kugou only)
        if (validation.kind === 'short_link') {
          const platform = resolveSinglePlatform(validation.platform);
          const userFallbackPlatform = resolveShortLinkUserFallbackPlatform(platform);
          const shortStartTime = Date.now();
          const probePlaylistSilently = Boolean(userFallbackPlatform);
          const singleRes = channelHint
            ? await parsePlaylist(targetUrl, controller.signal, platform, undefined, probePlaylistSilently, channelHint).catch(() => null)
            : await parsePlaylist(targetUrl, controller.signal, platform, undefined, probePlaylistSilently).catch(() => null);
          if (isStale()) return;

          if (singleRes && singleRes.success && singleRes.data) {
            if (probePlaylistSilently) {
              void recordResolveEvent({
                platform: singleRes.data.platform || platform || 'qqmusic',
                outcome: 'success_playlist',
                trackCount: singleRes.data.trackCount ?? singleRes.data.tracks?.length,
                latencyMs: Date.now() - shortStartTime,
              });
            }
            applyPlaylistResult(singleRes.data, { platformHint: platform || 'unknown', skipScroll });
            return;
          }

          // Fallback to user playlists (only supported for qqmusic / netease / kugou)
          const singleErrCode = singleRes && !singleRes.success ? singleRes.error?.code : undefined;
          const shouldTryUserFallback =
            Boolean(userFallbackPlatform) &&
            singleErrCode !== 'RATE_LIMITED' &&
            singleErrCode !== 'UPSTREAM_ERROR' &&
            singleErrCode !== 'UPSTREAM_TIMEOUT';

          let userRes: ApiResponse<UserPlaylistsData> | null = null;
          if (shouldTryUserFallback && userFallbackPlatform) {
            userRes = await fetchUserPlaylists(targetUrl, controller.signal, userFallbackPlatform).catch(() => null);
            if (isStale()) return;

            if (userRes && userRes.success && userRes.data && userRes.data.playlists.length > 0) {
              applyUserPlaylistsResult(userRes.data, userFallbackPlatform);
              return;
            }
          } else if (probePlaylistSilently && singleRes && !singleRes.success && singleErrCode) {
            void recordResolveEvent({
              platform: platform || 'unknown',
              outcome: 'failure',
              failureCode: singleErrCode.toLowerCase(),
              latencyMs: Date.now() - shortStartTime,
            });
          }

          setError(
            (singleRes && !singleRes.success ? singleRes.error : null) ||
              (userRes && !userRes.success ? userRes.error : null) || {
                code: 'PLAYLIST_NOT_FOUND',
                message: '短链接解析失败或未找到对应歌单/主页，请检查链接后重试。',
              },
          );
          setState('error');
          recordClarityParseFailure(platform || 'unknown');
          return;
        }

        // Case C: Explicit single playlist URL -> Parse single playlist directly
        if (validation.kind === 'single_playlist_url') {
          const platform = resolveSinglePlatform(validation.platform, 'qqmusic')!;
          const res = channelHint
            ? await parsePlaylist(targetUrl, controller.signal, platform, undefined, undefined, channelHint, undefined, forceRefresh)
            : forceRefresh
            ? await parsePlaylist(targetUrl, controller.signal, platform, undefined, undefined, undefined, undefined, true)
            : await parsePlaylist(targetUrl, controller.signal, platform);
          if (isStale()) return;

          if (res.success) {
            applyPlaylistResult(res.data, { platformHint: platform, skipScroll });
          } else {
            setError(res.error);
            setState('error');
            recordClarityParseFailure(platform);
          }
          return;
        }

        // Case D: Numeric input -> Smart cross-platform & cross-type search
        if (validation.kind === 'numeric') {
          const isLikelyQishui = targetUrl.length >= 19;
          if (isLikelyQishui) {
            const qishuiRes = channelHint
              ? await parsePlaylist(targetUrl, controller.signal, 'qishui', undefined, undefined, channelHint).catch(() => null)
              : await parsePlaylist(targetUrl, controller.signal, 'qishui').catch(() => null);

            if (isStale()) return;

            if (qishuiRes && qishuiRes.success && qishuiRes.data && qishuiRes.data.name) {
              applyPlaylistResult(qishuiRes.data, { platformHint: 'qishui', skipScroll });
              return;
            }

            setError(
              pickLookupFailure([qishuiRes], {
                code: 'PLAYLIST_NOT_FOUND',
                message: `未找到 ID 为 “${targetUrl}” 的汽水音乐歌单，请检查输入是否正确。`,
              }),
            );
            setState('error');
            recordClarityParseFailure('qishui');
            return;
          }

          const probeStartTime = Date.now();
          const [qqSingleRes, qqUserRes, neteaseSingleRes, neteaseUserRes] = await Promise.all([
            parsePlaylist(targetUrl, controller.signal, 'qqmusic', undefined, true).catch(() => null),
            fetchUserPlaylists(targetUrl, controller.signal, 'qqmusic', undefined, true).catch(() => null),
            parsePlaylist(targetUrl, controller.signal, 'netease', undefined, true).catch(() => null),
            fetchUserPlaylists(targetUrl, controller.signal, 'netease', undefined, true).catch(() => null),
          ]);

          if (isStale()) return;

          const candidates: DisambiguationItem[] = [];

          if (qqSingleRes && qqSingleRes.success && qqSingleRes.data && qqSingleRes.data.name) {
            candidates.push({
              id: qqSingleRes.data.id || targetUrl,
              platform: 'qqmusic',
              type: 'playlist',
              title: qqSingleRes.data.name,
              subtitle: `创建者: ${qqSingleRes.data.creator || '未知'}`,
              count: qqSingleRes.data.trackCount ?? qqSingleRes.data.tracks?.length ?? 0,
              coverUrl: qqSingleRes.data.coverUrl,
              data: qqSingleRes.data,
            });
          }

          if (qqUserRes && qqUserRes.success && qqUserRes.data && qqUserRes.data.playlists?.length > 0) {
            candidates.push({
              id: qqUserRes.data.userId || targetUrl,
              platform: 'qqmusic',
              type: 'user',
              title: qqUserRes.data.nickname || `QQ 用户 (${targetUrl})`,
              subtitle: `包含 ${qqUserRes.data.total || qqUserRes.data.playlists.length} 个公开歌单`,
              count: qqUserRes.data.total || qqUserRes.data.playlists.length,
              coverUrl: qqUserRes.data.playlists[0]?.coverUrl,
              data: qqUserRes.data,
            });
          }

          if (neteaseSingleRes && neteaseSingleRes.success && neteaseSingleRes.data && neteaseSingleRes.data.name) {
            candidates.push({
              id: neteaseSingleRes.data.id || targetUrl,
              platform: 'netease',
              type: 'playlist',
              title: neteaseSingleRes.data.name,
              subtitle: `创建者: ${neteaseSingleRes.data.creator || '未知'}`,
              count: neteaseSingleRes.data.trackCount ?? neteaseSingleRes.data.tracks?.length ?? 0,
              coverUrl: neteaseSingleRes.data.coverUrl,
              data: neteaseSingleRes.data,
            });
          }

          if (neteaseUserRes && neteaseUserRes.success && neteaseUserRes.data && neteaseUserRes.data.playlists?.length > 0) {
            candidates.push({
              id: neteaseUserRes.data.userId || targetUrl,
              platform: 'netease',
              type: 'user',
              title: neteaseUserRes.data.nickname || `网易云用户 (${targetUrl})`,
              subtitle: `包含 ${neteaseUserRes.data.total || neteaseUserRes.data.playlists.length} 个公开歌单`,
              count: neteaseUserRes.data.total || neteaseUserRes.data.playlists.length,
              coverUrl: neteaseUserRes.data.playlists[0]?.coverUrl,
              data: neteaseUserRes.data,
            });
          }

          if (candidates.length === 0) {
            // Rate limiting / upstream / network failures must not be reported as "not found".
            const pickedFailure = pickLookupFailure([qqSingleRes, qqUserRes, neteaseSingleRes, neteaseUserRes], {
              code: 'PLAYLIST_NOT_FOUND',
              message: `在 QQ 音乐 与 网易云音乐 中均未找到 ID 为 “${targetUrl}” 的歌单或用户公开主页，请检查输入是否正确。`,
            });
            const pickedDetails =
              pickedFailure.details && typeof pickedFailure.details === 'object'
                ? (pickedFailure.details as Record<string, unknown>)
                : undefined;
            void recordResolveEvent({
              platform: 'unknown',
              outcome: 'failure',
              failureCode: pickedFailure.code.toLowerCase(),
              failureReason:
                typeof pickedDetails?.reason === 'string'
                  ? pickedDetails.reason
                  : undefined,
              latencyMs: Date.now() - probeStartTime,
            });
            setError(pickedFailure);
            setState('error');
            recordClarityParseFailure();
          } else if (candidates.length === 1) {
            // Unambiguous: Directly load matched item
            const only = candidates[0];
            void recordResolveEvent({
              platform: only.platform,
              outcome: only.type === 'playlist' ? 'success_playlist' : 'success_user',
              trackCount:
                only.type === 'playlist'
                  ? ((only.data as Playlist).trackCount ?? (only.data as Playlist).tracks?.length)
                  : undefined,
              latencyMs: Date.now() - probeStartTime,
            });
            if (only.type === 'playlist') {
              applyPlaylistResult(only.data as Playlist, { platformHint: only.platform });
            } else {
              applyUserPlaylistsResult(only.data as UserPlaylistsData, only.platform);
            }
          } else {
            // Ambiguous: 2 or more targets matched across platforms/types
            void recordResolveEvent({
              platform: 'unknown',
              outcome: 'failure',
              failureCode: 'ambiguous_input',
              latencyMs: Date.now() - probeStartTime,
            });
            openDisambiguation(candidates, targetUrl);
            setState('idle');
          }
          return;
        }
      } catch (err: unknown) {
        // Aborted (reset / superseded) requests exit silently: no error, no telemetry.
        if ((err instanceof Error && err.name === 'AbortError') || isStale()) {
          return;
        }

        setError({
          code: 'NETWORK_ERROR',
          message: '网络连接异常，请检查网络连接后重试。',
        });
        setState('error');
        recordClarityParseFailure();
      } finally {
        if (requestIdRef.current === currentRequestId) {
          inFlightTargetRef.current = null;
        }
      }
    },
    [
      cancelInFlight,
      scrollToTop,
      openDisambiguation,
      applyPlaylistResult,
      applyUserPlaylistsResult,
      recordClarityParseFailure,
    ],
  );

  const handleReload = useCallback(() => {
    scrollToTop();
    const currentPlaylist = playlistRef.current;
    if (currentPlaylist) {
      const target = currentPlaylist.sourceUrl || currentPlaylist.id;
      const platform = resolveSinglePlatform(currentPlaylist.platform);
      const channel =
        currentPlaylist.platform === 'qishui' ? currentPlaylist.channel : undefined;
      void handleParse(target, platform, 'playlist', false, channel, false, true);
      return;
    }
    void handleParse(undefined, undefined, undefined, false, undefined, false, true);
  }, [scrollToTop, handleParse]);

  const handleReset = useCallback(() => {
    // Invalidate (not just abort) the in-flight request so its AbortError / swallowed
    // `.catch(() => null)` branches cannot surface an error after the reset.
    cancelInFlight();
    lastRetryActionRef.current = null;
    clearParseCache();
    setInputUrl('');
    setPlaylist(null);
    setUserPlaylists(null);
    clearChannelCache();
    setError(null);
    setFeedbackSubmitted(false);
    resetViewMode();
    resetDisambiguation();
    setState('idle');
    scrollToTop();
  }, [cancelInFlight, scrollToTop, clearChannelCache, resetViewMode, resetDisambiguation]);

  const handleCancelParse = useCallback(() => {
    cancelInFlight();
    setError(null);
    if (playlistRef.current || userPlaylistsRef.current) {
      setState('success');
    } else {
      setState('idle');
    }
  }, [cancelInFlight]);

  const handleRetry = useCallback(() => {
    if (lastRetryActionRef.current) {
      lastRetryActionRef.current();
    } else {
      void handleParse();
    }
  }, [handleParse]);

  const handleSelectDisambiguationPlaylist = useCallback(
    (selectedPlaylist: Playlist) => {
      // An explicit choice supersedes any request that may still be in flight.
      cancelInFlight();
      closeDisambiguation();
      applyPlaylistResult(selectedPlaylist, { cacheChannel: false });
    },
    [cancelInFlight, closeDisambiguation, applyPlaylistResult],
  );

  const handleSelectDisambiguationUser = useCallback(
    (selectedUser: UserPlaylistsData) => {
      cancelInFlight();
      closeDisambiguation();
      applyUserPlaylistsResult(selectedUser);
    },
    [cancelInFlight, closeDisambiguation, applyUserPlaylistsResult],
  );

  const handleQuickSample = useCallback(
    (
      sampleInput: string,
      platformHint?: SupportedPlatform,
      modeHint?: 'user' | 'playlist',
    ) => {
      setInputUrl(sampleInput);
      handleParse(sampleInput, platformHint, modeHint, true);
    },
    [handleParse],
  );

  const handleLookupFallbackUser = useCallback(
    (userId: string, platform: SupportedPlatform) => {
      setInputUrl(userId);
      void handleParse(userId, platform, 'user', false);
    },
    [handleParse],
  );

  const handleFeedback = useCallback(async () => {
    const currentError = errorRef.current;
    if (!currentError || feedbackSubmittedRef.current) return;
    const reason =
      typeof currentError.details === 'object' &&
      currentError.details !== null &&
      !Array.isArray(currentError.details)
        ? (currentError.details as { reason?: unknown }).reason
        : undefined;
    if (
      reason === 'empty' ||
      reason === 'too_long' ||
      reason === 'invalid_text' ||
      reason === 'non_playlist_url' ||
      reason === 'missing_playlist_id'
    ) {
      return;
    }
    const result = await submitFeedback(inputUrlRef.current, currentError.code);
    if (result.success) {
      setFeedbackSubmitted(true);
    }
  }, []);

  const handleSwitchChannel = useCallback(
    async (targetChannel: 'qishui' | 'douyin') => {
      const currentPlaylist = playlistRef.current;
      if (!currentPlaylist) return;
      const currentChannel = currentPlaylist.channel || 'qishui';
      // If clicking the current channel, it is a re-parse request (bypass cache)
      const isReparse = targetChannel === currentChannel;
      const cached = optionsRef.current.getCachedChannel?.(currentPlaylist.id, targetChannel);

      if (!isReparse && cached) {
        cancelInFlight();
        setError(null);
        setPlaylist(cached);
        setState('success');
        return;
      }

      const targetUrl = currentPlaylist.sourceUrl || currentPlaylist.id;
      await handleParse(targetUrl, 'qishui', 'playlist', false, targetChannel, true, isReparse);
    },
    [cancelInFlight, handleParse],
  );

  const handleViewAllUserPlaylists = useCallback(async () => {
    const auth = getKugouAuth();
    if (!auth) return;
    lastRetryActionRef.current = () => {
      void handleViewAllUserPlaylists();
    };
    cancelInFlight();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const currentRequestId = ++requestIdRef.current;
    const isStale = () => requestIdRef.current !== currentRequestId || controller.signal.aborted;

    setState('loading');
    setError(null);
    scrollToTop();

    try {
      const res = await fetchUserPlaylists(auth.userid, controller.signal, 'kugou', auth);
      if (isStale()) return;
      if (res.success) {
        applyUserPlaylistsResult(res.data, 'kugou');
      } else {
        setError(res.error);
        setState('error');
        recordClarityParseFailure('kugou');
      }
    } catch (err: unknown) {
      if ((err instanceof Error && err.name === 'AbortError') || isStale()) return;
      setError({ code: 'NETWORK_ERROR', message: '网络连接异常，请重试。' });
      setState('error');
    }
  }, [cancelInFlight, scrollToTop, applyUserPlaylistsResult, recordClarityParseFailure]);

  const handleDrilldownToSingle = useCallback(
    async (playlistIdOrUrl: string, platformOverride?: UserPlaylistPlatformId) => {
      cancelInFlight();

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const currentRequestId = ++requestIdRef.current;
      const isStale = () => requestIdRef.current !== currentRequestId || controller.signal.aborted;

      const currentUserPlaylists = userPlaylistsRef.current;
      const platform = platformOverride || resolveUserPlatform(currentUserPlaylists?.platform);

      const isHttpUrl = /^https?:\/\//i.test(playlistIdOrUrl);
      const matchedSummary = !isHttpUrl
        ? currentUserPlaylists?.playlists.find((p) => p.id === playlistIdOrUrl)
        : undefined;
      const candidateSourceUrl = matchedSummary?.sourceUrl;
      const isUsableSourceUrl =
        Boolean(candidateSourceUrl) &&
        !candidateSourceUrl!.endsWith('/songlist/') &&
        !candidateSourceUrl!.endsWith('/songlist');
      const effectiveTarget = isHttpUrl
        ? playlistIdOrUrl
        : isUsableSourceUrl
        ? candidateSourceUrl!
        : playlistIdOrUrl;

      lastRetryActionRef.current = () => {
        void handleDrilldownToSingle(effectiveTarget, platform);
      };

      saveScrollPosition?.();

      if (/^https?:\/\//i.test(effectiveTarget)) {
        setInputUrl(effectiveTarget);
      }
      setState('loading');
      setError(null);

      scrollToTop();

      try {
        const res = await parsePlaylist(effectiveTarget, controller.signal, platform);
        if (isStale()) return;

        if (res.success) {
          applyPlaylistResult(res.data, {
            platformHint: platform,
            preserveUserPlaylists: true,
            cacheChannel: false,
          });
        } else {
          setError(res.error);
          setState('error');
          if (userPlaylistsRef.current) {
            scrollToElement('user-playlists');
          }
          recordClarityParseFailure(platform);
        }
      } catch (err: unknown) {
        if ((err instanceof Error && err.name === 'AbortError') || isStale()) {
          return;
        }
        setError({
          code: 'NETWORK_ERROR',
          message: '网络连接异常，请检查网络连接后重试。',
        });
        setState('error');
        if (userPlaylistsRef.current) {
          scrollToElement('user-playlists');
        }
        recordClarityParseFailure();
      }
    },
    [
      cancelInFlight,
      saveScrollPosition,
      scrollToTop,
      scrollToElement,
      applyPlaylistResult,
      recordClarityParseFailure,
    ],
  );

  return {
    inputUrl,
    setInputUrl,
    state,
    setState,
    playlist,
    userPlaylists,
    error,
    feedbackSubmitted,
    handleParse,
    handleReload,
    handleReset,
    handleCancelParse,
    cancelInFlight,
    handleRetry,
    handleQuickSample,
    handleLookupFallbackUser,
    handleFeedback,
    handleSwitchChannel,
    handleViewAllUserPlaylists,
    handleDrilldownToSingle,
    handleSelectDisambiguationPlaylist,
    handleSelectDisambiguationUser,
  };
}
