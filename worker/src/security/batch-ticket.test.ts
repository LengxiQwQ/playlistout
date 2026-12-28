import { describe, it, expect } from 'vitest';
import {
  generateBatchTicket,
  verifyBatchTicket,
  resolveBatchTicketTarget,
  MAX_BATCH_TICKET_IDS,
} from './batch-ticket';

describe('Batch Ticket Attestation & Security Verification', () => {
  const secret = 'test-secret-batch-key-12345';
  const clientIp = '192.168.1.100';
  const platform = 'netease';
  const sampleIds = ['1001', '1002', '1003', '2439182390'];

  it('generates a valid batch ticket string formatted as b1.<payload>.<sig>', async () => {
    const ticket = await generateBatchTicket({
      clientIp,
      platform,
      playlistIds: sampleIds,
      secret,
    });

    expect(ticket).toBeTypeOf('string');
    const parts = ticket.split('.');
    expect(parts.length).toBe(3);
    expect(parts[0]).toBe('b1');
    expect(parts[1].length).toBeGreaterThan(10);
    expect(parts[2].length).toBe(64); // SHA-256 hex length
  });

  it('successfully verifies a valid batch ticket matching exact platform and canonical ID', async () => {
    const ticket = await generateBatchTicket({
      clientIp,
      platform,
      playlistIds: sampleIds,
      secret,
    });

    const target = resolveBatchTicketTarget('1002', 'netease');
    expect(target).toEqual({ platform: 'netease', canonicalId: '1002' });

    const result = await verifyBatchTicket(ticket, clientIp, target, secret);
    expect(result.valid).toBe(true);
    expect(result.claims).toBeDefined();
    expect(result.claims?.ids).toEqual(sampleIds);
    expect(result.claims?.plt).toBe('netease');
    expect(result.claims?.delay).toBe(450);
  });

  it('successfully verifies when input is a full same-platform URL resolving to an allowed canonical ID', async () => {
    const ticket = await generateBatchTicket({
      clientIp,
      platform,
      playlistIds: sampleIds,
      secret,
    });

    const fullUrl = 'https://music.163.com/#/playlist?id=2439182390';
    const target = resolveBatchTicketTarget(fullUrl);
    expect(target).toEqual({ platform: 'netease', canonicalId: '2439182390' });

    const result = await verifyBatchTicket(ticket, clientIp, target, secret);
    expect(result.valid).toBe(true);
  });

  it('rejects a ticket when requested playlist ID is not in the allowed list', async () => {
    const ticket = await generateBatchTicket({
      clientIp,
      platform,
      playlistIds: sampleIds,
      secret,
    });

    const target = resolveBatchTicketTarget('999999999', 'netease');
    const result = await verifyBatchTicket(ticket, clientIp, target, secret);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('RESOURCE_NOT_IN_TICKET');
  });

  it('rejects a ticket when requested URL contains a different canonical ID', async () => {
    const ticket = await generateBatchTicket({
      clientIp,
      platform,
      playlistIds: sampleIds,
      secret,
    });

    const target = resolveBatchTicketTarget('https://music.163.com/#/playlist?id=88888888');
    const result = await verifyBatchTicket(ticket, clientIp, target, secret);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('RESOURCE_NOT_IN_TICKET');
  });

  it('blocks attached query parameter bypass (&x=<allowedId>) targeting an unauthorized playlist', async () => {
    const ticket = await generateBatchTicket({
      clientIp,
      platform: 'netease',
      playlistIds: sampleIds,
      secret,
    });

    const forgedUrl = 'https://music.163.com/playlist?id=99999999&x=2439182390';
    const target = resolveBatchTicketTarget(forgedUrl);
    expect(target).toEqual({ platform: 'netease', canonicalId: '99999999' });

    const result = await verifyBatchTicket(ticket, clientIp, target, secret);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('RESOURCE_NOT_IN_TICKET');

    const forgedQQ = 'https://y.qq.com/n/ryqq/playlist/99999999?x=2439182390';
    const qqTicket = await generateBatchTicket({
      clientIp,
      platform: 'qqmusic',
      playlistIds: sampleIds,
      secret,
    });
    const qqTarget = resolveBatchTicketTarget(forgedQQ);
    expect(qqTarget).toEqual({ platform: 'qqmusic', canonicalId: '99999999' });
    const qqResult = await verifyBatchTicket(qqTicket, clientIp, qqTarget, secret);
    expect(qqResult.valid).toBe(false);
    expect(qqResult.reason).toBe('RESOURCE_NOT_IN_TICKET');
  });

  it('blocks cross-platform bypass even when the canonical ID appears in claims.ids', async () => {
    const neteaseTicket = await generateBatchTicket({
      clientIp,
      platform: 'netease',
      playlistIds: ['2439182390'],
      secret,
    });

    const qqTarget = resolveBatchTicketTarget('https://y.qq.com/n/ryqq/playlist/2439182390');
    expect(qqTarget).toEqual({ platform: 'qqmusic', canonicalId: '2439182390' });

    const result = await verifyBatchTicket(neteaseTicket, clientIp, qqTarget, secret);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('PLATFORM_MISMATCH');
  });

  it('rejects short links from using batch tickets', async () => {
    expect(resolveBatchTicketTarget('https://163cn.tv/2439182390')).toBeNull();
    expect(resolveBatchTicketTarget('https://c6.y.qq.com/base/fcgi-bin/u?__=2439182390')).toBeNull();
    expect(resolveBatchTicketTarget('https://t1.kugou.com/abcde123')).toBeNull();
    expect(resolveBatchTicketTarget('https://t.kuwo.cn/abcde123')).toBeNull();
    expect(resolveBatchTicketTarget('https://c.migu.cn/0mp9YM')).toBeNull();
    expect(resolveBatchTicketTarget('https://qishui.douyin.com/s/iXHhmCAW/')).toBeNull();
    expect(resolveBatchTicketTarget('https://spotify.link/abcde')).toBeNull();
    expect(resolveBatchTicketTarget('https://geo.music.apple.com/cn/playlist/pl.u-123')).toBeNull();

    const ticket = await generateBatchTicket({
      clientIp,
      platform: 'netease',
      playlistIds: ['2439182390'],
      secret,
    });
    const result = await verifyBatchTicket(
      ticket,
      clientIp,
      resolveBatchTicketTarget('https://163cn.tv/2439182390'),
      secret,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('RESOURCE_NOT_IN_TICKET');
  });

  it('rejects a ticket when client IP does not match the ticket binding', async () => {
    const ticket = await generateBatchTicket({
      clientIp: '192.168.1.100',
      platform,
      playlistIds: sampleIds,
      secret,
    });

    const result = await verifyBatchTicket(
      ticket,
      '10.0.0.1',
      { platform: 'netease', canonicalId: '1001' },
      secret,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('IP_MISMATCH');
  });

  it('rejects a tampered payload', async () => {
    const ticket = await generateBatchTicket({
      clientIp,
      platform,
      playlistIds: sampleIds,
      secret,
    });

    const parts = ticket.split('.');
    const tamperedPayload = parts[1].slice(0, -2) + 'AA';
    const tamperedTicket = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    const result = await verifyBatchTicket(
      tamperedTicket,
      clientIp,
      { platform: 'netease', canonicalId: '1001' },
      secret,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('INVALID_SIGNATURE');
  });

  it('rejects a tampered signature', async () => {
    const ticket = await generateBatchTicket({
      clientIp,
      platform,
      playlistIds: sampleIds,
      secret,
    });

    const parts = ticket.split('.');
    const tamperedSig = 'a'.repeat(64);
    const tamperedTicket = `${parts[0]}.${parts[1]}.${tamperedSig}`;

    const result = await verifyBatchTicket(
      tamperedTicket,
      clientIp,
      { platform: 'netease', canonicalId: '1001' },
      secret,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('INVALID_SIGNATURE');
  });

  it('rejects an expired ticket', async () => {
    const ticket = await generateBatchTicket({
      clientIp,
      platform,
      playlistIds: sampleIds,
      secret,
      ttlSeconds: -10,
    });

    const result = await verifyBatchTicket(
      ticket,
      clientIp,
      { platform: 'netease', canonicalId: '1001' },
      secret,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('EXPIRED');
  });

  it('caps the allowed playlist IDs at MAX_BATCH_TICKET_IDS (60)', async () => {
    const hugeList = Array.from({ length: 100 }, (_, i) => String(100000 + i));
    const ticket = await generateBatchTicket({
      clientIp,
      platform,
      playlistIds: hugeList,
      secret,
    });

    const result = await verifyBatchTicket(
      ticket,
      clientIp,
      { platform: 'netease', canonicalId: '100000' },
      secret,
    );
    expect(result.valid).toBe(true);
    expect(result.claims?.ids.length).toBe(MAX_BATCH_TICKET_IDS);
    expect(result.claims?.ids).toContain('100059');
    expect(result.claims?.ids).not.toContain('100060');
  });
});
