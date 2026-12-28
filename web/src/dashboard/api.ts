/**
 * API client for PlaylistOut Maintainer Dashboard
 */

import { API_BASE_URL, REMOTE_API_BASE_URL } from '../api/client';
import { DEFAULT_API_TIMEOUT_MS, fetchWithTimeout } from '../api/fetchWithTimeout';
import type { AnalyticsSnapshot } from './types';

export class DashboardApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code = 'DASHBOARD_API_ERROR', status = 500) {
    super(message);
    this.name = 'DashboardApiError';
    this.code = code;
    this.status = status;
  }
}

export async function fetchSnapshot(token: string): Promise<AnalyticsSnapshot> {
  const tryUrls = [
    `${API_BASE_URL}/api/internal/analytics/v2/snapshot`,
    ...(import.meta.env.DEV && !import.meta.env.VITE_API_BASE_URL
      ? [`${REMOTE_API_BASE_URL}/api/internal/analytics/v2/snapshot`]
      : []),
  ];

  let lastError: Error | null = null;
  for (const url of tryUrls) {
    try {
      const res = await fetchWithTimeout(
        url,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
        DEFAULT_API_TIMEOUT_MS,
      );

      if (!res.ok) {
        let errMsg = `HTTP ${res.status}`;
        let errCode = 'UPSTREAM_ERROR';
        try {
          const body = await res.json();
          if (body.error?.message) errMsg = body.error.message;
          if (body.error?.code) errCode = body.error.code;
        } catch {
          // Non-JSON error body
        }
        throw new DashboardApiError(errMsg, errCode, res.status);
      }

      const body = await res.json();
      if (!body.success || !body.data) {
        throw new DashboardApiError(body.error?.message || 'Snapshot response invalid', body.error?.code || 'INVALID_SNAPSHOT');
      }

      return body.data as AnalyticsSnapshot;
    } catch (err) {
      lastError = err as Error;
      if (err instanceof DashboardApiError && (err.status === 401 || err.status === 403)) {
        throw err;
      }
    }
  }

  throw lastError || new DashboardApiError('Failed to fetch snapshot from all available endpoints', 'NETWORK_ERROR');
}

export async function updateFeedbackStatus(token: string, id: number, status: string): Promise<void> {
  // Never fall back PUT write operations to REMOTE_API_BASE_URL in DEV:
  // mutating production D1 when local Worker is down is unsafe.
  const targetUrl = `${API_BASE_URL}/api/internal/feedback?id=${encodeURIComponent(id)}&status=${encodeURIComponent(status)}`;

  const res = await fetchWithTimeout(
    targetUrl,
    {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    },
    DEFAULT_API_TIMEOUT_MS,
  );

  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body.error?.message) msg = body.error.message;
    } catch {
      // ignore
    }
    throw new DashboardApiError(msg, 'FEEDBACK_UPDATE_FAILED', res.status);
  }

  const body = await res.json();
  if (!body.success) {
    throw new DashboardApiError(body.error?.message || 'Update feedback failed', 'FEEDBACK_UPDATE_FAILED');
  }
}
