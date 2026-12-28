import { describe, it, expect, beforeEach, vi } from 'vitest';
import app from '../index';
import { resetRateLimits } from '../security/rate-limit';
import { generateBatchTicket } from '../security/batch-ticket';
import { getBatchTicketSecret } from '../env';
import * as playlistService from '../services/playlist-service';
import * as userService from '../services/user-service';

describe('Batch Export Rate Limit Integration & Isolation', () => {
  const secret = 'test-insights-admin-token';
  const clientIp = '203.0.113.42';

  const mockEnv: any = {
    INSIGHTS_ADMIN_TOKEN: secret,
    DB: undefined,
  };
  const batchSecret = getBatchTicketSecret(mockEnv);

  beforeEach(() => {
    resetRateLimits();
    vi.restoreAllMocks();
    vi.spyOn(playlistService, 'parsePlaylistService').mockResolvedValue({
      playlist: {
        id: '100001',
        platform: 'netease',
        name: 'Mock Playlist',
        trackCount: 1,
        tracks: [],
      } as any,
      platform: 'netease',
    });
  });

  it('proves standard web requests are rate-limited after 30 requests within a minute', async () => {
    const sessionRes = await app.request('/api/session/token', {
      method: 'GET',
      headers: {
        'cf-connecting-ip': clientIp,
        origin: 'https://playlistout.lengxiqwq.com',
      },
    }, mockEnv);
    const sessionData: any = await sessionRes.json();
    const sessionToken = sessionData.data.token;

    for (let i = 1; i <= 30; i++) {
      const res = await app.request('/api/playlist?url=100001&platform=netease', {
        method: 'GET',
        headers: {
          'cf-connecting-ip': clientIp,
          'x-playlistout-session': sessionToken,
          origin: 'https://playlistout.lengxiqwq.com',
        },
      }, mockEnv);
      expect(res.status).not.toBe(429);
    }

    const blockedRes = await app.request('/api/playlist?url=100001&platform=netease', {
      method: 'GET',
      headers: {
        'cf-connecting-ip': clientIp,
        'x-playlistout-session': sessionToken,
        origin: 'https://playlistout.lengxiqwq.com',
      },
    }, mockEnv);

    expect(blockedRes.status).toBe(429);
    const body: any = await blockedRes.json();
    expect(body.error?.code).toBe('RATE_LIMITED');
    expect(blockedRes.headers.get('retry-after')).toBeTruthy();
  });

  it('allows 50 batch requests without 429 when carrying a valid Scoped Batch Ticket matching exact platform & canonical ID', async () => {
    const playlistIds = Array.from({ length: 50 }, (_, i) => String(200001 + i));

    const batchTicket = await generateBatchTicket({
      clientIp,
      platform: 'netease',
      playlistIds,
      secret: batchSecret,
    });

    for (let i = 0; i < 50; i++) {
      const targetUrl = encodeURIComponent(`https://music.163.com/#/playlist?id=${playlistIds[i]}`);
      const res = await app.request(`/api/playlist?url=${targetUrl}`, {
        method: 'GET',
        headers: {
          'cf-connecting-ip': clientIp,
          'x-playlistout-batch': batchTicket,
          origin: 'https://playlistout.lengxiqwq.com',
        },
      }, mockEnv);

      expect(res.status).not.toBe(429);
    }
  });

  it('preserves the user universal interactive 30 req/min quota when batch requests execute', async () => {
    const sessionRes = await app.request('/api/session/token', {
      method: 'GET',
      headers: {
        'cf-connecting-ip': clientIp,
        origin: 'https://playlistout.lengxiqwq.com',
      },
    }, mockEnv);
    const sessionData: any = await sessionRes.json();
    const sessionToken = sessionData.data.token;

    const playlistIds = Array.from({ length: 40 }, (_, i) => String(300001 + i));
    const batchTicket = await generateBatchTicket({
      clientIp,
      platform: 'netease',
      playlistIds,
      secret: batchSecret,
    });

    for (let i = 0; i < 35; i++) {
      const res = await app.request(`/api/playlist?url=${playlistIds[i]}&platform=netease`, {
        method: 'GET',
        headers: {
          'cf-connecting-ip': clientIp,
          'x-playlistout-batch': batchTicket,
        },
      }, mockEnv);
      expect(res.status).not.toBe(429);
    }

    const interactiveRes = await app.request('/api/playlist?url=https://music.163.com/playlist?id=999999', {
      method: 'GET',
      headers: {
        'cf-connecting-ip': clientIp,
        'x-playlistout-session': sessionToken,
        origin: 'https://playlistout.lengxiqwq.com',
      },
    }, mockEnv);

    expect(interactiveRes.status).not.toBe(429);
  });

  it('rejects unlisted playlist IDs from the batch bucket and falls back to standard limiter', async () => {
    const playlistIds = ['100001', '100002'];
    const batchTicket = await generateBatchTicket({
      clientIp,
      platform: 'netease',
      playlistIds,
      secret: batchSecret,
    });

    for (let i = 0; i < 6; i++) {
      const res = await app.request('/api/playlist?url=https://music.163.com/playlist?id=999999', {
        method: 'GET',
        headers: {
          'cf-connecting-ip': clientIp,
          'x-playlistout-batch': batchTicket,
        },
      }, mockEnv);
      expect(res.status).not.toBe(429);
    }

    const blockedRes = await app.request('/api/playlist?url=https://music.163.com/playlist?id=999999', {
      method: 'GET',
      headers: {
        'cf-connecting-ip': clientIp,
        'x-playlistout-batch': batchTicket,
      },
    }, mockEnv);

    expect(blockedRes.status).toBe(429);
  });

  it('blocks cross-platform and attached query parameter (&x=<id>) batch ticket rate-limit bypasses', async () => {
    const neteaseTicket = await generateBatchTicket({
      clientIp: '198.51.100.77',
      platform: 'netease',
      playlistIds: ['2439182390'],
      secret: batchSecret,
    });

    // 1. Attached query param bypass: targets unauthorized NetEase ID 99999999 while appending &x=2439182390
    const forgedQueryUrl = encodeURIComponent('https://music.163.com/playlist?id=99999999&x=2439182390');
    for (let i = 0; i < 6; i++) {
      const res = await app.request(`/api/playlist?url=${forgedQueryUrl}`, {
        method: 'GET',
        headers: {
          'cf-connecting-ip': '198.51.100.77',
          'x-playlistout-batch': neteaseTicket,
        },
      }, mockEnv);
      expect(res.status).not.toBe(429);
    }
    const blockedQueryBypass = await app.request(`/api/playlist?url=${forgedQueryUrl}`, {
      method: 'GET',
      headers: {
        'cf-connecting-ip': '198.51.100.77',
        'x-playlistout-batch': neteaseTicket,
      },
    }, mockEnv);
    expect(blockedQueryBypass.status).toBe(429);

    // 2. Cross-platform bypass: targets QQ Music playlist 2439182390 with a NetEase ticket
    const crossPlatformIp = '198.51.100.78';
    const crossTicket = await generateBatchTicket({
      clientIp: crossPlatformIp,
      platform: 'netease',
      playlistIds: ['2439182390'],
      secret: batchSecret,
    });
    const qqUrl = encodeURIComponent('https://y.qq.com/n/ryqq/playlist/2439182390');
    for (let i = 0; i < 6; i++) {
      const res = await app.request(`/api/playlist?url=${qqUrl}`, {
        method: 'GET',
        headers: {
          'cf-connecting-ip': crossPlatformIp,
          'x-playlistout-batch': crossTicket,
        },
      }, mockEnv);
      expect(res.status).not.toBe(429);
    }
    const blockedCrossPlatform = await app.request(`/api/playlist?url=${qqUrl}`, {
      method: 'GET',
      headers: {
        'cf-connecting-ip': crossPlatformIp,
        'x-playlistout-batch': crossTicket,
      },
    }, mockEnv);
    expect(blockedCrossPlatform.status).toBe(429);
  });

  it('enforces a maximum of 2 batch ticket issuances per 60s on user playlists and enters cooldown', async () => {
    vi.spyOn(userService, 'fetchUserPlaylistsService').mockResolvedValue({
      userData: {
        platform: 'netease',
        userId: 'test_user',
        nickname: 'Test User',
        total: 2,
        playlists: [
          { id: '100001', name: 'PL 1', trackCount: 5, sourceUrl: 'https://music.163.com/#/playlist?id=100001' },
          { id: '100002', name: 'PL 2', trackCount: 5, sourceUrl: 'https://music.163.com/#/playlist?id=100002' },
        ],
      },
      platform: 'netease',
    });

    const testIp = '198.51.100.99';

    const res1 = await app.request('/api/user/playlists?uin=test_user&platform=netease', {
      method: 'GET',
      headers: { 'cf-connecting-ip': testIp },
    }, mockEnv);
    const data1: any = await res1.json();
    expect(data1.data.batchTicket).toBeTruthy();
    expect(data1.data.batchCooldownSeconds).toBeUndefined();

    const res2 = await app.request('/api/user/playlists?uin=test_user&platform=netease', {
      method: 'GET',
      headers: { 'cf-connecting-ip': testIp },
    }, mockEnv);
    const data2: any = await res2.json();
    expect(data2.data.batchTicket).toBeTruthy();

    const res3 = await app.request('/api/user/playlists?uin=test_user&platform=netease', {
      method: 'GET',
      headers: { 'cf-connecting-ip': testIp },
    }, mockEnv);
    const data3: any = await res3.json();
    expect(res3.status).toBe(200);
    expect(data3.data.batchTicket).toBeUndefined();
    expect(data3.data.batchCooldownSeconds).toBeGreaterThan(0);
    expect(res3.headers.get('x-playlistout-batch-cooldown')).toBeTruthy();
  });
});
