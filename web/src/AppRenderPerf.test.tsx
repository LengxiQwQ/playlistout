import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import * as client from './api/client';

const perfState = vi.hoisted(() => ({
  statsJournalRenders: 0,
  pluginEcosystemRenders: 0,
  statsIsMemo: false,
  ecosystemIsMemo: false,
}));

vi.mock('./components/stats/StatsJournal', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./components/stats/StatsJournal')>();
  const ActualStatsJournal = actual.StatsJournal;
  perfState.statsIsMemo = (ActualStatsJournal as any)?.$$typeof === Symbol.for('react.memo');
  const ProfiledStatsJournal = React.memo((props: any) => {
    perfState.statsJournalRenders += 1;
    return <ActualStatsJournal {...props} />;
  });
  return {
    ...actual,
    StatsJournal: ProfiledStatsJournal,
  };
});

vi.mock('./components/ecosystem/PluginEcosystem', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./components/ecosystem/PluginEcosystem')>();
  const ActualPluginEcosystem = actual.PluginEcosystem;
  perfState.ecosystemIsMemo = (ActualPluginEcosystem as any)?.$$typeof === Symbol.for('react.memo');
  const ProfiledPluginEcosystem = React.memo(() => {
    perfState.pluginEcosystemRenders += 1;
    return <ActualPluginEcosystem />;
  });
  return {
    ...actual,
    PluginEcosystem: ProfiledPluginEcosystem,
  };
});

import { App } from './App';
import { Header } from './components/layout/Header';
import { Hero } from './components/layout/Hero';
import { InfoNotes } from './components/layout/InfoNotes';
import { RunningDaysStamp } from './components/stats/RunningDaysStamp';
import { DeveloperPanel } from './components/developer/DeveloperPanel';
import { Footer } from './components/layout/Footer';
import { ResultPaper } from './components/playlist/ResultPaper';
import { TrackTable } from './components/TrackTable';

describe('App render stability on input typing (P2.6)', () => {
  beforeEach(() => {
    client._resetStatsCacheForTesting();
    vi.spyOn(client, 'fetchStats').mockResolvedValue({
      success: false,
      error: { code: 'NETWORK_ERROR', message: 'mocked offline' },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ platforms: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    client._resetStatsCacheForTesting();
  });

  it('wraps static/heavy section components with React.memo and skips re-rendering StatsJournal & PluginEcosystem on typing', async () => {
    perfState.statsJournalRenders = 0;
    perfState.pluginEcosystemRenders = 0;

    render(<App />);

    expect(perfState.statsIsMemo).toBe(true);
    expect(perfState.ecosystemIsMemo).toBe(true);
    for (const Comp of [
      Header,
      Hero,
      InfoNotes,
      RunningDaysStamp,
      DeveloperPanel,
      Footer,
      ResultPaper,
      TrackTable,
    ]) {
      expect((Comp as any).$$typeof).toBe(Symbol.for('react.memo'));
    }

    const initialStatsRenders = perfState.statsJournalRenders;
    const initialPluginRenders = perfState.pluginEcosystemRenders;
    expect(initialStatsRenders).toBeGreaterThanOrEqual(1);
    expect(initialPluginRenders).toBeGreaterThanOrEqual(1);

    const input = screen.getByPlaceholderText(/粘贴公开歌单链接/);
    fireEvent.change(input, { target: { value: 'h' } });
    fireEvent.change(input, { target: { value: 'ht' } });
    fireEvent.change(input, { target: { value: 'https://y.qq.com/n/ryqq/playlist/12345' } });

    expect(perfState.statsJournalRenders).toBe(initialStatsRenders);
    expect(perfState.pluginEcosystemRenders).toBe(initialPluginRenders);
    await act(async () => {
      await Promise.resolve();
    });
  });
});
