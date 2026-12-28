import React, { Suspense, useState, useCallback, useEffect, useMemo } from 'react';
import { recordVisit } from './api/client';
import { LanguageProvider, useTranslation } from './i18n';
import { ThemeProvider } from './theme';
import { setClarityTag } from './analytics/clarity';
import { Header } from './components/layout/Header';
import { Hero } from './components/layout/Hero';
import { SearchNote } from './components/playlist/SearchNote';
import { LoadingNote } from './components/playlist/LoadingNote';
import { InfoNotes } from './components/layout/InfoNotes';
import { PluginEcosystem } from './components/ecosystem/PluginEcosystem';
// import { DesktopCliSection } from './components/desktop/DesktopCliSection';
import { DeveloperPanel } from './components/developer/DeveloperPanel';
import { StatsJournal, RunningDaysStamp } from './components/stats/StatsJournal';
import { Footer } from './components/layout/Footer';
import { ModalShellFallback } from './components/ui/ModalShellFallback';
import { LazyKugouAuthModal, loadKugouAuthModal } from './components/auth/LazyKugouAuthModal';
import { scheduleStaggeredIdlePrefetch } from './utils/export/prefetch';
import { PinboardLayout } from './components/layout/PinboardLayout';
import { TimelineLayout } from './components/layout/TimelineLayout';
import { useViewportLayout } from './hooks/useViewportLayout';
import { useViewMode } from './hooks/useViewMode';
import { useDisambiguation } from './hooks/useDisambiguation';
import { useChannelCache } from './hooks/useChannelCache';
import { usePlaylistParser } from './hooks/usePlaylistParser';
import { scrollBehavior } from './utils/scroll';

const loadResultPaper = () =>
  import('./components/playlist/ResultPaper').then((m) => ({ default: m.ResultPaper }));
const loadUserPlaylistsPaper = () =>
  import('./components/playlist/UserPlaylistsPaper').then((m) => ({ default: m.UserPlaylistsPaper }));
const loadPrivacyModal = () =>
  import('./components/PrivacyModal').then((m) => ({ default: m.PrivacyModal }));
const loadDisambiguationModal = () =>
  import('./components/playlist/DisambiguationModal').then((m) => ({ default: m.DisambiguationModal }));

const LazyResultPaper = React.lazy(loadResultPaper);
const LazyUserPlaylistsPaper = React.lazy(loadUserPlaylistsPaper);
const LazyPrivacyModal = React.lazy(loadPrivacyModal);
const LazyDisambiguationModal = React.lazy(loadDisambiguationModal);

const ResultPaperFallback: React.FC = () => (
  <section
    className="result-paper-section"
    style={{ maxWidth: 'var(--result-paper-width)', margin: '0 auto' }}
  >
    <LoadingNote />
  </section>
);

export const AppContent: React.FC = () => {
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [hasOpenedPrivacy, setHasOpenedPrivacy] = useState(false);
  const [hasOpenedDisambiguation, setHasOpenedDisambiguation] = useState(false);
  const [isKugouAuthOpen, setIsKugouAuthOpen] = useState(false);
  const [hasOpenedKugouAuth, setHasOpenedKugouAuth] = useState(false);
  const { language } = useTranslation();

  const { viewMode, setViewMode, saveScrollPosition, returnToBatch, resetViewMode } = useViewMode('single');
  const {
    isDisambiguationOpen, disambiguationCandidates, disambiguationQueryId,
    openDisambiguation, closeDisambiguation, resetDisambiguation,
  } = useDisambiguation();
  const { getCachedChannel, setCachedChannel, clearChannelCache } = useChannelCache();

  const scrollToTop = useCallback(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
    }
  }, []);

  const scrollToElement = useCallback((elementId: string) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const performScroll = () => {
      const el = document.getElementById(elementId);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
        return true;
      }
      return false;
    };

    // Wait for React to commit the newly parsed ResultPaper / UserPlaylistsPaper;
    // only retry once if the target element has not mounted yet (e.g. Suspense chunk).
    requestAnimationFrame(() => {
      if (!performScroll()) {
        setTimeout(performScroll, 60);
      }
    });
  }, []);

  const {
    inputUrl, setInputUrl, state, setState, playlist, userPlaylists,
    error, feedbackSubmitted, handleParse, handleReload,
    handleReset, handleCancelParse, cancelInFlight, handleRetry, handleQuickSample, handleLookupFallbackUser,
    handleFeedback, handleSwitchChannel,
    handleViewAllUserPlaylists, handleDrilldownToSingle,
    handleSelectDisambiguationPlaylist, handleSelectDisambiguationUser,
  } = usePlaylistParser({
    scrollToTop, scrollToElement, setCachedChannel, getCachedChannel,
    setViewMode, openDisambiguation, closeDisambiguation, resetDisambiguation,
    resetViewMode, clearChannelCache, saveScrollPosition,
  });

  useEffect(() => {
    recordVisit();
    if (typeof window !== 'undefined' && window.location) {
      const hash = window.location.hash.toLowerCase();
      if (hash.startsWith('#/dashboard') || hash.startsWith('#dashboard')) {
        window.location.replace('/dashboard/' + window.location.search);
      }
    }
    return scheduleStaggeredIdlePrefetch([
      loadResultPaper,
      loadUserPlaylistsPaper,
      loadPrivacyModal,
      loadDisambiguationModal,
      loadKugouAuthModal,
    ]);
  }, []);

  const layoutMode = useViewportLayout();

  useEffect(() => {
    setClarityTag('language', language);
  }, [language]);

  const handleReturnToBatch = useCallback(() => {
    cancelInFlight();
    setState('success');
    returnToBatch(Boolean(userPlaylists));
  }, [cancelInFlight, setState, returnToBatch, userPlaylists]);

  const handleOpenKugouAuth = useCallback(() => {
    setHasOpenedKugouAuth(true);
    setIsKugouAuthOpen(true);
  }, []);

  const handleCloseKugouAuth = useCallback(() => {
    setIsKugouAuthOpen(false);
  }, []);

  const handleKugouAuthSuccess = useCallback(() => {
    if (state === 'error') {
      handleRetry();
    } else if (viewMode === 'single' && playlist) {
      handleReload();
    } else if (inputUrl.trim()) {
      void handleParse();
    }
  }, [state, handleRetry, viewMode, playlist, handleReload, inputUrl, handleParse]);

  const handleClearInput = useCallback(() => {
    setInputUrl('');
  }, [setInputUrl]);

  const handleTriggerParse = useCallback(() => {
    void handleParse();
  }, [handleParse]);

  const handleOpenPrivacy = useCallback(() => {
    setHasOpenedPrivacy(true);
    setIsPrivacyOpen(true);
  }, []);

  const handleClosePrivacy = useCallback(() => {
    setIsPrivacyOpen(false);
  }, []);

  if (isDisambiguationOpen && !hasOpenedDisambiguation) {
    setHasOpenedDisambiguation(true);
  }

  const hasExistingResult =
    (viewMode === 'single' && Boolean(playlist)) ||
    (viewMode === 'batch' && Boolean(userPlaylists));

  const headerNode = useMemo(() => <Header onBrandClick={handleReset} />, [handleReset]);
  const heroNode = useMemo(() => <Hero />, []);
  const searchNode = (
    <SearchNote
      inputUrl={inputUrl}
      onInputChange={setInputUrl}
      onClear={handleClearInput}
      onParse={handleTriggerParse}
      onCancel={handleCancelParse}
      isLoading={state === 'loading'}
      error={state === 'error' && !hasExistingResult ? error : null}
      onRetry={handleRetry}
      onLookupUser={handleLookupFallbackUser}
      onFeedback={handleFeedback}
      feedbackSubmitted={feedbackSubmitted}
      onSelectSample={handleQuickSample}
    />
  );

  const singleResultNode =
    (state === 'success' || state === 'loading' || state === 'error') && viewMode === 'single' && playlist ? (
      <Suspense fallback={<ResultPaperFallback />}>
        <LazyResultPaper
          playlist={playlist}
          onReset={handleReset}
          onReturnToBatch={userPlaylists ? handleReturnToBatch : undefined}
          onReload={handleReload}
          onSwitchChannel={handleSwitchChannel}
          isReloading={state === 'loading'}
          onViewAllUserPlaylists={handleViewAllUserPlaylists}
          inlineError={state === 'error' ? error : null}
          onRetry={handleRetry}
          onOpenKugouAuth={handleOpenKugouAuth}
          onLookupUser={handleLookupFallbackUser}
          onFeedback={handleFeedback}
          feedbackSubmitted={feedbackSubmitted}
        />
      </Suspense>
    ) : null;

  const batchResultNode =
    (state === 'success' || state === 'loading' || state === 'error') && viewMode === 'batch' && userPlaylists ? (
      <Suspense fallback={<ResultPaperFallback />}>
        <LazyUserPlaylistsPaper
          key={`${userPlaylists.platform}:${userPlaylists.userId}`}
          userData={userPlaylists}
          onReset={handleReset}
          onSelectSinglePlaylist={handleDrilldownToSingle}
          inlineError={state === 'error' ? error : null}
          onRetry={handleRetry}
          onOpenKugouAuth={handleOpenKugouAuth}
          onLookupUser={handleLookupFallbackUser}
          onFeedback={handleFeedback}
          feedbackSubmitted={feedbackSubmitted}
        />
      </Suspense>
    ) : null;

  const resultNode = singleResultNode || batchResultNode;
  const ecosystemNode = useMemo(() => <PluginEcosystem />, []);
  const infoNotesNode = useMemo(() => <InfoNotes />, []);
  const statsNode = useMemo(() => <StatsJournal />, []);
  const developerNode = useMemo(() => <DeveloperPanel />, []);
  const stampNode = useMemo(() => <RunningDaysStamp />, []);
  const footerNode = useMemo(() => <Footer onOpenPrivacy={handleOpenPrivacy} />, [handleOpenPrivacy]);

  const layoutSlots = useMemo(
    () => ({
      header: headerNode,
      hero: heroNode,
      search: searchNode,
      result: resultNode,
      ecosystem: ecosystemNode,
      infoNotes: infoNotesNode,
      stats: statsNode,
      developer: developerNode,
      stamp: stampNode,
      footer: footerNode,
    }),
    [
      headerNode,
      heroNode,
      searchNode,
      resultNode,
      ecosystemNode,
      infoNotesNode,
      statsNode,
      developerNode,
      stampNode,
      footerNode,
    ],
  );

  return (
    <div className="journal-container" style={{ position: 'relative' }}>
      {layoutMode === 'b' ? (
        <PinboardLayout slots={layoutSlots} />
      ) : (
        <TimelineLayout slots={layoutSlots} />
      )}

      {(isPrivacyOpen || hasOpenedPrivacy) && (
        <Suspense fallback={isPrivacyOpen ? <ModalShellFallback maxWidth="620px" /> : null}>
          <LazyPrivacyModal
            isOpen={isPrivacyOpen}
            onClose={handleClosePrivacy}
          />
        </Suspense>
      )}

      {(isDisambiguationOpen || hasOpenedDisambiguation) && (
        <Suspense fallback={isDisambiguationOpen ? <ModalShellFallback maxWidth="640px" /> : null}>
          <LazyDisambiguationModal
            isOpen={isDisambiguationOpen}
            onClose={closeDisambiguation}
            queryId={disambiguationQueryId}
            candidates={disambiguationCandidates}
            onSelectPlaylist={handleSelectDisambiguationPlaylist}
            onSelectUserPlaylists={handleSelectDisambiguationUser}
          />
        </Suspense>
      )}

      {(isKugouAuthOpen || hasOpenedKugouAuth) && (
        <Suspense fallback={isKugouAuthOpen ? <ModalShellFallback maxWidth="480px" /> : null}>
          <LazyKugouAuthModal
            isOpen={isKugouAuthOpen}
            onClose={handleCloseKugouAuth}
            onSuccess={handleKugouAuthSuccess}
          />
        </Suspense>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <LanguageProvider defaultLanguage="zh-CN">
        <AppContent />
      </LanguageProvider>
    </ThemeProvider>
  );
};

export default App;
