import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { ApiError, UserPlaylistsData, UserPlaylistSummary } from '../../api/types';
import type { PlatformId } from '../../constants/platforms';
import { recordBatchExportPlaylists } from '../../api/client';
import { useTranslation } from '../../i18n';
import { Paper } from '../ui/Paper';
import { Tape } from '../ui/Tape';
import { Sticker } from '../ui/Sticker';
import { MarkerButton } from '../ui/MarkerButton';
import { ParseErrorAlert } from './ParseErrorAlert';
import {
  type BatchExportFormat,
  type BatchFetchProgress,
  type BatchPlaylistFailure,
  fetchMultiplePlaylists,
  exportToMultiSheetExcel,
  exportToZip,
} from '../../utils/batchExport';
import { prefetchJszip, prefetchXlsx, scheduleIdlePrefetch } from '../../utils/export';
import {
  getPlatformConfig,
  getPlatformName,
  getPlatformUserIdLabel,
} from '../../utils/platform';
import { resolveDisplayArtworkUrl } from '../../utils/artwork';
import { useToast } from '../../hooks/useToast';
import { devOnlyHint } from '../../api/devHint';

export interface UserPlaylistsPaperProps {
  userData: UserPlaylistsData;
  onReset: () => void;
  onSelectSinglePlaylist: (playlistIdOrUrl: string, platform?: 'qqmusic' | 'netease' | 'kugou') => void;
  inlineError?: ApiError | null;
  onRetry?: () => void;
  onOpenKugouAuth?: () => void;
  onLookupUser?: (userId: string, platform: PlatformId) => void;
  onFeedback?: () => void;
  feedbackSubmitted?: boolean;
}

export const UserPlaylistsPaper: React.FC<UserPlaylistsPaperProps> = ({
  userData,
  onReset,
  onSelectSinglePlaylist,
  inlineError,
  onRetry,
  onOpenKugouAuth,
  onLookupUser,
  onFeedback,
  feedbackSubmitted = false,
}) => {
  const { t, format: formatString, language } = useTranslation();
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    setRetryCount(0);
  }, [userData.userId]);

  // Selected playlist IDs (capped at 50 for optimal batch stability)
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    userData.playlists.slice(0, 50).map((p) => p.id),
  );

  // Selected batch format
  const [batchFormat, setBatchFormat] = useState<BatchExportFormat>('multi_sheet_xlsx');

  // Export progress & state
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const isExportingRef = useRef<boolean>(false);
  const [progress, setProgress] = useState<BatchFetchProgress | null>(null);
  const { message: toastMessage, variant: toastVariant, show: showToast } = useToast(3000);
  const [batchFailures, setBatchFailures] = useState<BatchPlaylistFailure[]>([]);
  const [batchResultBanner, setBatchResultBanner] = useState<{
    total: number;
    success: number;
    failed: number;
  } | null>(null);

  // Abort controller for batch operations
  const abortControllerRef = useRef<AbortController | null>(null);

  // Abort any in-flight batch export when the paper unmounts (e.g. user resets or drills down).
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      isExportingRef.current = false;
    };
  }, []);

  useEffect(() => {
    return scheduleIdlePrefetch(() => {
      prefetchXlsx();
      prefetchJszip();
    });
  }, []);

  // Cooldown countdown state (max 2 batch operations per minute)
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(() => userData.batchCooldownSeconds || 0);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const interval = setInterval(() => {
      setCooldownSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldownSeconds]);

  const isCooldownActive = cooldownSeconds > 0 && !userData.batchTicket;

  const totalTracks = userData.playlists.reduce((acc, p) => acc + p.trackCount, 0);

  // Batch selection is capped at 50 playlists, so "all selected" means "the cap is reached".
  const maxSelectable = Math.min(userData.playlists.length, 50);
  const isAllSelected = maxSelectable > 0 && selectedIds.length >= maxSelectable;

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(userData.playlists.slice(0, 50).map((p) => p.id));
      if (userData.playlists.length > 50) {
        showToast(t.userPlaylists.selectCapToast, 'info');
      }
    }
  };

  const handleToggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleCancelExport = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    isExportingRef.current = false;
    setIsExporting(false);
    setProgress(null);
    showToast(t.userPlaylists.exportCancelled, 'info');
  };

  const handleStartBatchExport = async () => {
    if (isExportingRef.current) {
      return;
    }

    if (isCooldownActive) {
      showToast(formatString(t.userPlaylists.cooldownToast, { seconds: cooldownSeconds }), 'info');
      return;
    }

    let targets = userData.playlists.filter((p) => selectedIds.includes(p.id));
    if (targets.length === 0) {
      showToast(t.userPlaylists.selectAtLeastOne, 'info');
      return;
    }

    if (targets.length > 50) {
      showToast(t.userPlaylists.batchCapToast, 'info');
      targets = targets.slice(0, 50);
    }

    isExportingRef.current = true;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsExporting(true);
    setBatchFailures([]);
    setBatchResultBanner(null);

    try {
      const platform = userData.platform === 'netease' ? 'netease' : (userData.platform === 'kugou' ? 'kugou' : 'qqmusic');
      const { successfulPlaylists, failedCount, failures } = await fetchMultiplePlaylists(
        targets,
        (p) => {
          if (!controller.signal.aborted) setProgress(p);
        },
        controller.signal,
        platform,
        userData.batchTicket,
      );

      // Cancelled (or unmounted) while fetching: no export, no banner, no toast, no telemetry.
      if (controller.signal.aborted) return;

      setBatchFailures(failures);
      setBatchResultBanner({
        total: targets.length,
        success: successfulPlaylists.length,
        failed: failedCount,
      });

      if (successfulPlaylists.length === 0) {
        const firstErr = failures[0];
        showToast(
          firstErr?.code
            ? formatString(t.userPlaylists.batchFailAllWithCodeToast, { code: firstErr.code })
            : t.userPlaylists.batchFailAllToast,
          'error',
        );
        return;
      }

      setProgress({
        current: targets.length,
        total: targets.length,
        currentPlaylistName: '',
        status: 'packaging',
        failedCount,
      });

      if (batchFormat === 'multi_sheet_xlsx') {
        await exportToMultiSheetExcel(successfulPlaylists, userData.nickname, userData.platform);
      } else {
        const zipResult = await exportToZip(
          successfulPlaylists,
          userData.nickname,
          batchFormat,
          userData.platform,
          controller.signal,
        );
        // Cancelled while the archive was being compressed: the download was skipped.
        if (zipResult.aborted || controller.signal.aborted) return;
      }

      // Record batch export telemetry in single packed HTTP request
      recordBatchExportPlaylists(successfulPlaylists, batchFormat, userData.platform);

      if (failedCount > 0) {
        // Partial success: the file was downloaded, so this is a notice rather than an error.
        showToast(formatString(t.userPlaylists.exportPartialFail, { count: failedCount }), 'info');
      } else {
        showToast(t.userPlaylists.exportSuccess, 'success');
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error('Batch export failed:', err);
      showToast(t.userPlaylists.batchErrorToast, 'error');
    } finally {
      // Only the task that still owns the ref may reset shared state; a newer task keeps its own.
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        isExportingRef.current = false;
        setIsExporting(false);
        setProgress(null);
      }
    }
  };

  return (
    <div>
      {/* Transitional journal hint */}
      <div
        className="font-note result-transition-hint"
        style={{
          maxWidth: 'var(--search-note-width)',
          margin: '0 auto calc(var(--ruled-line-height, 38px) * 1.15)',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.65rem',
          fontSize: 'clamp(1.2rem, 2.6vw, 1.65rem)',
          color: 'var(--text-faint)',
          minHeight: 'var(--ruled-line-height, 38px)',
          lineHeight: 1.4,
        }}
      >
        <span>{t.result.doneParsingHint}</span>
      </div>

      <section
        id="user-playlists"
        data-testid="user-playlists"
        className="result-paper-section"
        style={{
          maxWidth: 'var(--result-paper-width)',
          margin: '0 auto',
          position: 'relative',
        }}
      >
        {/* Decorative yellow sparkle */}
        <div
          className="user-playlists-sparkle result-star-reveal"
          style={{
            position: 'absolute',
            right: '-2rem',
            top: '-2.5rem',
            color: 'var(--accent-lemon)',
            fontSize: '4rem',
            userSelect: 'none',
            zIndex: 15,
            '--rot': '12deg',
          }}
          aria-hidden="true"
        >
          ✦
        </div>

        {/* Decorative Tape (stuck on the corner) */}
        <div className="user-playlists-corner-tape" style={{ position: 'absolute', top: '-1rem', left: '-2.5rem', zIndex: 20 }}>
          <Tape
            color="pink"
            rotateDeg={-12}
            className="result-tape-reveal"
            style={{
              width: '10.5rem',
              height: '2.5rem',
              '--rot': '-12deg',
            }}
          />
        </div>

        <Paper
          color="white"
          borderVariant="default"
          shadow="paper"
          className="result-paper-card"
          interactive={false}
          style={{ padding: '2.5rem' }}
        >
          {inlineError && onRetry && (
            <div style={{ marginBottom: '1.5rem' }}>
              <ParseErrorAlert
                error={inlineError}
                onRetry={onRetry}
                retryCount={retryCount}
                onRetryCountIncrement={() => setRetryCount((prev) => prev + 1)}
                onOpenKugouAuth={onOpenKugouAuth}
                onLookupUser={onLookupUser}
                onFeedback={onFeedback}
                feedbackSubmitted={feedbackSubmitted}
              />
            </div>
          )}
          {/* Header Area */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: '1rem',
              marginBottom: '1.5rem',
              borderBottom: '2px dashed var(--line)',
              paddingBottom: '1.5rem',
            }}
          >
            <div data-clarity-mask="true">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
                <Sticker
                  as="span"
                  color={getPlatformConfig(userData.platform).color}
                  rotateDeg={-1}
                  style={{ padding: '0.2rem 0.6rem', fontSize: '0.85rem' }}
                >
                  {getPlatformName(userData.platform, language)} · {t.userPlaylists.collectionSticker}
                </Sticker>
                <span className="font-mono" style={{ fontSize: '0.9rem', color: 'var(--text-faint)' }}>
                  {getPlatformUserIdLabel(userData.platform, language)}: {userData.userId}
                </span>
              </div>

              <h2
                className="font-handwriting"
                style={{
                  fontSize: '2.25rem',
                  fontWeight: 700,
                  color: 'var(--text)',
                  margin: '0.25rem 0',
                }}
              >
                {formatString(t.userPlaylists.binderTitle, { nickname: userData.nickname })}
              </h2>

              <div
                className="font-note"
                style={{
                  fontSize: '1.25rem',
                  color: 'var(--text-faint)',
                  display: 'flex',
                  gap: '1rem',
                  flexWrap: 'wrap',
                  marginTop: '0.25rem',
                }}
              >
                <span>{formatString(t.userPlaylists.totalPlaylistsCount, { count: userData.playlists.length })}</span>
                <span>·</span>
                <span>{formatString(t.userPlaylists.totalTracksCount, { count: totalTracks })}</span>
              </div>
            </div>

            <MarkerButton variant="paper" onClick={onReset} style={{ fontSize: '0.95rem' }}>
              ✎ {t.result.parseAnother}
            </MarkerButton>
          </div>

          {/* Batch Export Control Panel (Sticky Note Style) */}
          <div
            style={{
              backgroundColor: 'var(--bg-sunken)',
              border: '2px solid var(--line-ink)',
              boxShadow: '3px 3px 0 var(--shadow-color)',
              borderRadius: '8px',
              padding: '1.5rem',
              marginBottom: '2rem',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '1rem',
                marginBottom: '1rem',
              }}
            >
              <span
                className="font-handwriting"
                style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--text)' }}
              >
                {t.userPlaylists.batchExportTitle}
              </span>
            </div>

            {/* Format Selection Stickers */}
            <div
              role="radiogroup"
              aria-label={t.userPlaylists.batchExportTitle}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '0.65rem',
                marginBottom: '1.25rem',
              }}
            >
              {[
                { id: 'multi_sheet_xlsx', label: t.userPlaylists.formatMultiSheet, bg: 'var(--tint-mint-bg)', rotate: -1 },
                { id: 'json', label: t.userPlaylists.formatZipJson, bg: 'var(--tint-sky-bg)', rotate: 1 },
                { id: 'xlsx', label: t.userPlaylists.formatZipXlsx, bg: 'var(--tint-lemon-bg)', rotate: -0.8 },
                { id: 'txt', label: t.userPlaylists.formatZipTxt, bg: 'var(--bg-surface)', rotate: 0.8 },
                { id: 'csv', label: t.userPlaylists.formatZipCsv, bg: 'var(--tint-strawberry-bg)', rotate: -1 },
                { id: 'm3u8', label: t.userPlaylists.formatZipM3u8, bg: 'var(--tint-taro-bg)', rotate: 1.2 },
              ].map((fmt) => {
                const isSelected = batchFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setBatchFormat(fmt.id as BatchExportFormat)}
                    disabled={isExporting}
                    className={`ui-hitbox user-playlists-format-chip ${isSelected ? 'is-selected' : ''}`}
                    style={{
                      cursor: isExporting ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <span
                      className="ui-face user-playlists-format-face"
                      style={{
                        border: isSelected ? '2px solid var(--line-ink)' : '1.75px solid var(--line-strong)',
                        backgroundColor: fmt.bg,
                        boxShadow: isSelected ? '3px 3px 0 var(--shadow-color)' : '1.5px 2px 0 color-mix(in srgb, var(--shadow-color) 50%, transparent)',
                        borderRadius: '12px 225px 12px 255px / 255px 12px 225px 12px',
                        padding: '0.45rem 0.9rem',
                        fontSize: '0.9rem',
                        color: 'var(--text)',
                        fontWeight: isSelected ? 800 : 600,
                        opacity: isSelected ? 1 : 0.85,
                        '--rot': isSelected ? `${fmt.rotate}deg` : `${fmt.rotate * 0.5}deg`,
                        '--chip-y': isSelected ? '-2px' : '0px',
                      }}
                    >
                      {isSelected ? '✓ ' : ''}
                      {fmt.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Action Row & Progress */}
            {isExporting && progress ? (
              <div
                className="font-sans"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1.5px dashed var(--line-ink)',
                  padding: '1rem',
                  borderRadius: '6px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span
                    className="font-sans"
                    style={{
                      fontSize: '0.95rem',
                      fontWeight: 600,
                      color: 'var(--status-normal-text)',
                      fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
                    }}
                  >
                    {progress.status === 'packaging'
                      ? (language === 'en-US'
                          ? `Packaging ${progress.total} playlists...`
                          : `正在打包生成文件（共 ${progress.total} 个歌单）...`)
                      : formatString(t.userPlaylists.exportingProgress, {
                          current: progress.current,
                          total: progress.total,
                          name: progress.currentPlaylistName,
                        })}
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelExport}
                    className="font-sans user-playlists-cancel-btn"
                    style={{
                      fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
                    }}
                  >
                    {t.userPlaylists.cancelExport}
                  </button>
                </div>

                <div
                  style={{
                    width: '100%',
                    height: '10px',
                    backgroundColor: 'var(--border-color)',
                    borderRadius: '999px',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      backgroundColor: 'var(--status-normal-border)',
                      transformOrigin: 'left center',
                      transform: `scaleX(${progress.total > 0 ? progress.current / progress.total : 0})`,
                      transition: 'transform 0.2s ease',
                    }}
                  />
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                <MarkerButton
                  variant="ink"
                  onClick={handleStartBatchExport}
                  onMouseEnter={() => {
                    prefetchXlsx();
                    prefetchJszip();
                  }}
                  onFocus={() => {
                    prefetchXlsx();
                    prefetchJszip();
                  }}
                  disabled={selectedIds.length === 0 || isCooldownActive}
                  style={{ padding: '0.65rem 1.5rem', fontSize: '1.05rem' }}
                >
                  {isCooldownActive
                    ? formatString(t.userPlaylists.cooldownButton, { seconds: cooldownSeconds })
                    : formatString(t.userPlaylists.batchExportBtn, { count: selectedIds.length })}
                </MarkerButton>
                {isCooldownActive && (
                  <span style={{ fontSize: '0.85rem', color: 'var(--status-pay-text)', fontWeight: 500 }}>
                    {t.userPlaylists.cooldownNotice}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Detailed Batch Result / Failure Summary Banner */}
          {batchResultBanner && (
            <div
              className="font-sans"
              style={{
                backgroundColor: batchResultBanner.success > 0 ? 'var(--status-normal-bg)' : 'var(--status-error-bg)',
                border: `2px solid ${batchResultBanner.success > 0 ? 'var(--status-normal-border)' : 'var(--status-error-border)'}`,
                boxShadow: `3px 3px 0 ${batchResultBanner.success > 0 ? 'var(--status-normal-border)' : 'var(--status-error-border)'}`,
                borderRadius: '8px',
                padding: '1.25rem 1.5rem',
                marginBottom: '2rem',
                fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <span style={{ fontSize: '1.25rem' }}>
                    {batchResultBanner.success > 0 ? (batchResultBanner.failed > 0 ? '⚠️' : '✅') : '❌'}
                  </span>
                  <h4
                    className="font-sans"
                    style={{
                      margin: 0,
                      fontSize: '1.05rem',
                      fontWeight: 600,
                      color: 'var(--text)',
                      fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
                    }}
                  >
                    {batchResultBanner.success === 0
                      ? formatString(t.userPlaylists.bannerAllFailed, { total: batchResultBanner.total })
                      : formatString(t.userPlaylists.bannerCompleted, {
                          success: batchResultBanner.success,
                          total: batchResultBanner.total,
                        })}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setBatchResultBanner(null)}
                  className="font-sans user-playlists-banner-close"
                  style={{
                    fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
                  }}
                  title={t.userPlaylists.closeBanner}
                  aria-label={t.userPlaylists.closeBanner}
                >
                  ✕
                </button>
              </div>

              {batchFailures.length > 0 && (
                <div
                  className="font-sans"
                  style={{
                    marginTop: '0.85rem',
                    borderTop: '1px dashed var(--line)',
                    paddingTop: '0.75rem',
                    fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
                  }}
                >
                  <div
                    className="font-sans"
                    style={{
                      fontSize: '0.95rem',
                      fontWeight: 600,
                      color: 'var(--status-error-text)',
                      marginBottom: '0.4rem',
                      fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
                    }}
                  >
                    {formatString(t.userPlaylists.failuresCount, { count: batchFailures.length })}
                  </div>
                  <ul
                    className="font-sans"
                    style={{
                      margin: 0,
                      paddingLeft: '1.25rem',
                      fontSize: '0.9rem',
                      color: 'var(--text)',
                      fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
                    }}
                  >
                    {batchFailures.map((f, idx) => (
                      <li key={idx} style={{ marginBottom: '0.35rem', lineHeight: 1.4 }}>
                        <span style={{ fontWeight: 600 }}>{f.name}</span>
                        <span className="font-mono" style={{ color: 'var(--text-faint)', marginLeft: '0.35rem' }}>[ID: {f.id}]</span>
                        <span style={{ color: 'var(--status-error-text)', marginLeft: '0.4rem' }}>
                          — {f.code ? `[${f.code}] ` : ''}{f.message}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {batchFailures.some((f) => f.code === 'NETWORK_ERROR') && (
                    <div
                      className="font-sans"
                      style={{
                        marginTop: '0.65rem',
                        fontSize: '0.85rem',
                        color: 'var(--text-muted)',
                        lineHeight: 1.4,
                        fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
                      }}
                    >
                      💡 {devOnlyHint(
                        t.userPlaylists.networkFailureHint,
                        '提示：检测到网络连接或跨域请求异常。若是在生产环境使用，请确保已部署最新包含跨域配置的 Worker API。',
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Playlist Rows Catalog */}
          <div style={{ marginTop: '1.5rem' }} data-clarity-mask="true">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3
                className="font-handwriting"
                style={{
                  fontSize: '1.5rem',
                  color: 'var(--text)',
                  margin: 0,
                }}
              >
                {formatString(t.userPlaylists.listHeaderTitle, { count: userData.playlists.length })}
              </h3>

              <button
                type="button"
                onClick={handleToggleSelectAll}
                className="font-handwriting user-playlists-select-all-btn"
              >
                {isAllSelected
                  ? t.userPlaylists.deselectAll
                  : formatString(t.userPlaylists.selectAll, { count: userData.playlists.length })}
              </button>
            </div>

            {userData.playlists.length === 0 ? (
              <p style={{ color: 'var(--text-faint)', fontStyle: 'italic' }}>{t.userPlaylists.noPlaylists}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                {userData.playlists.map((playlist: UserPlaylistSummary, idx: number) => {
                  const isChecked = selectedIds.includes(playlist.id);
                  const rowTints = [
                    'var(--bg-surface)',
                    'var(--tint-strawberry-bg-soft)',
                    'var(--tint-mint-bg-soft)',
                    'var(--tint-lemon-bg-soft)',
                    'var(--tint-taro-bg-soft)',
                  ];
                  const activeTint = rowTints[idx % rowTints.length];
                  return (
                    <div
                      key={playlist.id}
                      className={`user-playlists-row ${idx < 10 ? 'batch-row-reveal' : ''}`.trim()}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.85rem 1.25rem',
                        border: '1.75px solid var(--line-ink)',
                        boxShadow: isChecked ? '3px 3px 0 var(--shadow-color)' : '1px 1px 0 color-mix(in srgb, var(--shadow-color) 40%, transparent)',
                        backgroundColor: isChecked ? activeTint : 'var(--bg-sunken)',
                        borderRadius: '10px',
                        gap: '1rem',
                        transition: 'all 0.15s ease',
                        ...(idx < 10 ? { '--i': idx } : {}),
                      }}
                    >
                      {/* Left: Checkbox (44x44 touch target wrapper, 18x18 visual) + Cover + Info */}
                      <div className="user-playlists-row-info" style={{ display: 'flex', alignItems: 'center', gap: '1rem', flex: 1, minWidth: 0 }}>
                        <label
                          className="user-playlists-checkbox-hitbox"
                          style={{
                            position: 'relative',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: '44px',
                            height: '44px',
                            margin: '-13px',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleItem(playlist.id)}
                            aria-label={formatString(t.userPlaylists.selectPlaylistAria, { name: playlist.name })}
                            className="user-playlists-checkbox"
                            style={{
                              width: '18px',
                              height: '18px',
                              margin: 0,
                              cursor: 'pointer',
                              accentColor: 'var(--accent-strawberry)',
                            }}
                          />
                        </label>

                        {playlist.coverUrl ? (
                          <img
                            src={resolveDisplayArtworkUrl(playlist.coverUrl, 48) || playlist.coverUrl}
                            alt=""
                            width={48}
                            height={48}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              const img = e.currentTarget;
                              if (img.dataset.fallbackTried !== '1' && img.src !== playlist.coverUrl) {
                                img.dataset.fallbackTried = '1';
                                img.src = playlist.coverUrl!;
                              } else {
                                img.style.display = 'none';
                              }
                            }}
                            style={{
                              width: '48px',
                              height: '48px',
                              padding: '3px 3px 7px 3px',
                              backgroundColor: 'var(--bg-surface)',
                              borderRadius: '6px',
                              objectFit: 'cover',
                              border: '1.5px solid var(--line-ink)',
                              boxShadow: '2px 2px 0 color-mix(in srgb, var(--shadow-color) 65%, transparent)',
                              transform: idx % 2 === 0 ? 'rotate(-1.5deg)' : 'rotate(1.5deg)',
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: '48px',
                              height: '48px',
                              padding: '3px 3px 7px 3px',
                              borderRadius: '6px',
                              backgroundColor: 'var(--tint-lemon-bg)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '1.25rem',
                              flexShrink: 0,
                              border: '1.5px solid var(--line-ink)',
                              boxShadow: '2px 2px 0 color-mix(in srgb, var(--shadow-color) 65%, transparent)',
                              transform: idx % 2 === 0 ? 'rotate(-1.5deg)' : 'rotate(1.5deg)',
                            }}
                          >
                            🎵
                          </div>
                        )}

                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontWeight: 700,
                              fontSize: '1.05rem',
                              color: 'var(--text)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {playlist.name}
                          </div>
                          <div
                            className="font-note"
                            style={{
                              fontSize: '1.05rem',
                              color: 'var(--text-faint)',
                              display: 'flex',
                              gap: '0.75rem',
                              marginTop: '0.15rem',
                            }}
                          >
                            <span>{formatString(t.userPlaylists.trackCountLabel, { count: playlist.trackCount })}</span>
                            {playlist.listenNum !== undefined && playlist.listenNum > 0 && (
                              <span>{formatString(t.userPlaylists.playCountLabel, { count: playlist.listenNum.toLocaleString() })}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Actions */}
                      <div className="user-playlists-row-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={() => {
                            const isBareSonglistUrl =
                              playlist.sourceUrl &&
                              (playlist.sourceUrl.endsWith('/songlist/') || playlist.sourceUrl.endsWith('/songlist'));
                            const target =
                              playlist.sourceUrl && !isBareSonglistUrl
                                ? playlist.sourceUrl
                                : playlist.id
                                ? userData.platform === 'kugou'
                                  ? `https://m.kugou.com/songlist/?listid=${playlist.id}`
                                  : playlist.id
                                : playlist.sourceUrl || playlist.id;
                            onSelectSinglePlaylist(
                              target,
                              userData.platform === 'netease' ? 'netease' : (userData.platform === 'kugou' ? 'kugou' : 'qqmusic'),
                            );
                          }}
                          className="font-handwriting user-playlists-view-btn"
                        >
                          {t.userPlaylists.viewTracks} ↗
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Paper>
      </section>

      {/* Floating Toast */}
      {toastMessage && (() => {
        const isErrorToast = toastVariant === 'error';
        const toastNode = (
          <div
            className="user-playlists-toast"
            role="status"
            aria-live="polite"
            data-variant={toastVariant}
            style={{
              position: 'fixed',
              bottom: '2rem',
              left: '50%',
              transform: 'translateX(-50%)',
              backgroundColor: isErrorToast ? 'var(--status-error-bg)' : 'var(--toast-bg)',
              color: isErrorToast ? 'var(--status-error-text)' : 'var(--toast-text)',
              border: isErrorToast ? '1.5px solid var(--status-error-border)' : undefined,
              padding: '0.75rem 1.35rem',
              borderRadius: '999px',
              maxWidth: 'calc(100vw - 2rem)',
              textAlign: 'center',
              boxShadow: 'var(--shadow-modal)',
              zIndex: 1300,
              fontSize: '0.95rem',
              fontWeight: 500,
              animation: 'toastFadeIn 0.2s ease-out',
            }}
          >
            {isErrorToast && <span aria-hidden="true">✕ </span>}
            {toastMessage}
          </div>
        );
        return typeof document !== 'undefined' ? createPortal(toastNode, document.body) : toastNode;
      })()}
    </div>
  );
};
