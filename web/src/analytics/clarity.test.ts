import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Clarity from '@microsoft/clarity';
import {
  CLARITY_PROJECT_ID,
  CLARITY_EVENTS,
  CLARITY_TAG_KEYS,
  classifyPlaylistSize,
  initClarity,
  scheduleClarityInit,
  isClarityInitialized,
  shouldEnableClarity,
  trackClarityEvent,
  setClarityTag,
  _resetClarityForTesting,
} from './clarity';

vi.mock('@microsoft/clarity', () => ({
  default: {
    init: vi.fn(),
    setTag: vi.fn(),
    event: vi.fn(),
    identify: vi.fn(),
  },
}));

describe('Microsoft Clarity Adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetClarityForTesting();
    window.localStorage.removeItem('playlistout_clarity_debug');
  });

  afterEach(() => {
    _resetClarityForTesting();
    window.localStorage.removeItem('playlistout_clarity_debug');
  });

  describe('Configuration & Dimensions', () => {
    it('provides the correct default Clarity Project ID', () => {
      expect(CLARITY_PROJECT_ID).toBe('yloiqvw5lu');
    });

    it('defines fixed allowed product events', () => {
      expect(CLARITY_EVENTS).toEqual([
        'playlist_parse_success',
        'playlist_parse_failure',
        'playlist_export',
        'clipboard_copy',
      ]);
    });

    it('defines fixed low-sensitivity tag keys', () => {
      expect(CLARITY_TAG_KEYS).toEqual([
        'platform',
        'export_format',
        'clipboard_mode',
        'playlist_size_bucket',
        'language',
      ]);
    });

    it('correctly classifies playlist sizes matching worker dimensions', () => {
      expect(classifyPlaylistSize(undefined)).toBeNull();
      expect(classifyPlaylistSize(null as any)).toBeNull();
      expect(classifyPlaylistSize(-1)).toBeNull();
      expect(classifyPlaylistSize(0)).toBe('1-50');
      expect(classifyPlaylistSize(25)).toBe('1-50');
      expect(classifyPlaylistSize(50)).toBe('1-50');
      expect(classifyPlaylistSize(51)).toBe('51-200');
      expect(classifyPlaylistSize(200)).toBe('51-200');
      expect(classifyPlaylistSize(201)).toBe('201-500');
      expect(classifyPlaylistSize(500)).toBe('201-500');
      expect(classifyPlaylistSize(501)).toBe('501-1000');
      expect(classifyPlaylistSize(1000)).toBe('501-1000');
      expect(classifyPlaylistSize(1001)).toBe('1000+');
      expect(classifyPlaylistSize(5000)).toBe('1000+');
    });
  });

  describe('Environment Guard & Initialization', () => {
    it('disables Clarity by default in test mode', async () => {
      expect(shouldEnableClarity()).toBe(false);
      const initialized = await initClarity();
      expect(initialized).toBe(false);
      expect(isClarityInitialized()).toBe(false);
      expect(Clarity.init).not.toHaveBeenCalled();
    });

    it('prevents duplicate initialization (React StrictMode protection)', async () => {
      window.localStorage.setItem('playlistout_clarity_debug', 'true');
      expect(shouldEnableClarity()).toBe(true);

      const [firstCall, concurrentCall] = await Promise.all([
        initClarity('custom-test-id'),
        initClarity('custom-test-id'),
      ]);
      expect(firstCall).toBe(true);
      expect(concurrentCall).toBe(true);
      expect(isClarityInitialized()).toBe(true);
      expect(Clarity.init).toHaveBeenCalledTimes(1);
      expect(Clarity.init).toHaveBeenCalledWith('custom-test-id');

      // Subsequent call (e.g. StrictMode remount or HMR)
      const secondCall = await initClarity('custom-test-id');
      expect(secondCall).toBe(true);
      // Ensure Clarity.init was NOT called a second time
      expect(Clarity.init).toHaveBeenCalledTimes(1);
    });

    it('initializes with default project ID when enabled and none provided', async () => {
      window.localStorage.setItem('playlistout_clarity_debug', 'true');
      _resetClarityForTesting();

      const success = await initClarity();
      expect(success).toBe(true);
      expect(Clarity.init).toHaveBeenCalledWith('yloiqvw5lu');
    });

    it('fails silently and returns false when Clarity.init throws an exception', async () => {
      window.localStorage.setItem('playlistout_clarity_debug', 'true');
      (Clarity.init as any).mockImplementationOnce(() => {
        throw new Error('Blocked by adblocker / client security policy');
      });

      let initResult: boolean | undefined;
      await expect(
        (async () => {
          initResult = await initClarity('custom-test-id');
        })(),
      ).resolves.not.toThrow();

      expect(initResult).toBe(false);
      expect(isClarityInitialized()).toBe(false);
      expect(Clarity.init).toHaveBeenCalledTimes(1);
    });

    it('schedules initialization after load and idle callback when enabled', async () => {
      vi.useFakeTimers();
      try {
        window.localStorage.setItem('playlistout_clarity_debug', 'true');
        const originalRic = (window as any).requestIdleCallback;
        (window as any).requestIdleCallback = undefined;

        const cancel = scheduleClarityInit();
        expect(Clarity.init).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(2000);
        expect(Clarity.init).toHaveBeenCalledTimes(1);
        cancel();
        (window as any).requestIdleCallback = originalRic;
      } finally {
        vi.useRealTimers();
      }
    });

    it('enforces host guard: only canonical production host returns true', () => {
      expect(shouldEnableClarity('localhost')).toBe(false);
      expect(shouldEnableClarity('127.0.0.1')).toBe(false);
      expect(shouldEnableClarity('lengxiqwq.github.io')).toBe(false);
      expect(shouldEnableClarity('preview.pages.dev')).toBe(false);
      expect(shouldEnableClarity('deploy-preview-12.playlistout.pages.dev')).toBe(false);
      expect(shouldEnableClarity('playlistout.com')).toBe(false);
      expect(shouldEnableClarity('www.playlistout.com')).toBe(false);

      // Strictly canonical production host
      expect(shouldEnableClarity('playlistout.lengxiqwq.com')).toBe(true);
      expect(shouldEnableClarity('PLAYLISTOUT.LENGXIQWQ.COM')).toBe(true);
    });
  });

  describe('Event Tracking & Tags', () => {
    it('does not send events or tags when not initialized', () => {
      _resetClarityForTesting();
      trackClarityEvent('playlist_export');
      setClarityTag('platform', 'qqmusic');

      expect(Clarity.event).not.toHaveBeenCalled();
      expect(Clarity.setTag).not.toHaveBeenCalled();
    });

    it('queues valid events and tags before load, enforces whitelist, and replays after initClarity', async () => {
      _resetClarityForTesting();

      // Queue both valid and invalid values before Clarity initializes
      setClarityTag('language', 'zh-CN');
      setClarityTag('platform', 'https://y.qq.com/n/ryqq/playlist/12345' as any);
      setClarityTag('export_format', 'pdf' as any);
      trackClarityEvent('playlist_export');
      trackClarityEvent('page_visit' as any);

      expect(Clarity.setTag).not.toHaveBeenCalled();
      expect(Clarity.event).not.toHaveBeenCalled();

      window.localStorage.setItem('playlistout_clarity_debug', 'true');
      const ok = await initClarity('test-id');
      expect(ok).toBe(true);

      expect(Clarity.setTag).toHaveBeenCalledTimes(1);
      expect(Clarity.setTag).toHaveBeenCalledWith('language', 'zh-CN');
      expect(Clarity.event).toHaveBeenCalledTimes(1);
      expect(Clarity.event).toHaveBeenCalledWith('playlist_export');
    });

    it('safely handles errors inside Clarity.event when initialized without throwing', async () => {
      window.localStorage.setItem('playlistout_clarity_debug', 'true');
      await initClarity('test-id');
      expect(isClarityInitialized()).toBe(true);

      (Clarity.event as any).mockImplementationOnce(() => {
        throw new Error('Clarity SDK runtime network crash');
      });

      expect(() => trackClarityEvent('playlist_export')).not.toThrow();
      expect(Clarity.event).toHaveBeenCalledWith('playlist_export');
    });

    it('safely handles errors inside Clarity.setTag when initialized without throwing', async () => {
      window.localStorage.setItem('playlistout_clarity_debug', 'true');
      await initClarity('test-id');
      expect(isClarityInitialized()).toBe(true);

      (Clarity.setTag as any).mockImplementationOnce(() => {
        throw new Error('Clarity SDK runtime quota exceeded');
      });

      expect(() => setClarityTag('platform', 'qqmusic')).not.toThrow();
      expect(Clarity.setTag).toHaveBeenCalledWith('platform', 'qqmusic');
    });

    it('rejects invalid, unknown, or non-whitelisted tag values at runtime', async () => {
      window.localStorage.setItem('playlistout_clarity_debug', 'true');
      await initClarity('test-id');
      expect(isClarityInitialized()).toBe(true);

      // Attempt to pass arbitrary or sensitive values
      setClarityTag('platform', 'unsupported_vendor' as any);
      setClarityTag('platform', 'https://y.qq.com/n/ryqq/playlist/12345' as any);
      setClarityTag('export_format', 'pdf' as any);
      setClarityTag('clipboard_mode', 'unknown_mode' as any);
      setClarityTag('playlist_size_bucket', 'huge' as any);
      setClarityTag('language', 'ja-JP' as any);
      setClarityTag('platform', null as any);
      setClarityTag('platform', undefined as any);

      // None of the invalid values should be forwarded to Clarity.setTag
      expect(Clarity.setTag).not.toHaveBeenCalled();

      // Valid values should succeed
      setClarityTag('platform', 'kugou');
      expect(Clarity.setTag).toHaveBeenCalledWith('platform', 'kugou');

      setClarityTag('platform', 'kuwo');
      expect(Clarity.setTag).toHaveBeenCalledWith('platform', 'kuwo');

      setClarityTag('platform', 'migu');
      expect(Clarity.setTag).toHaveBeenCalledWith('platform', 'migu');

      setClarityTag('playlist_size_bucket', '51-200');
      expect(Clarity.setTag).toHaveBeenCalledWith('playlist_size_bucket', '51-200');

      setClarityTag('clipboard_mode', 'json');
      expect(Clarity.setTag).toHaveBeenCalledWith('clipboard_mode', 'json');
    });
  });

  describe('Privacy & Boundary Invariants', () => {
    it('does NOT expose or call Clarity.identify()', async () => {
      const adapter = await import('./clarity');
      expect((adapter as any).identify).toBeUndefined();
      expect((adapter as any).identifyUser).toBeUndefined();
      expect(Clarity.identify).not.toHaveBeenCalled();
    });

    it('only allows explicitly whitelisted tag keys', () => {
      // TypeScript type checking guarantees this at compile time,
      // and runtime includes check validates against arbitrary inputs
      expect(CLARITY_TAG_KEYS).not.toContain('url');
      expect(CLARITY_TAG_KEYS).not.toContain('playlist_id');
      expect(CLARITY_TAG_KEYS).not.toContain('song');
      expect(CLARITY_TAG_KEYS).not.toContain('token');
      expect(CLARITY_TAG_KEYS).not.toContain('auth');
    });

    it('only allows explicitly whitelisted events', () => {
      expect(CLARITY_EVENTS).not.toContain('page_visit');
      expect(CLARITY_EVENTS).not.toContain('page_view');
      expect(CLARITY_EVENTS).not.toContain('button_clicked');
    });
  });
});
