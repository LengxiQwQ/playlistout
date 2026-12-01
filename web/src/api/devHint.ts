/**
 * Developer-only hints for API failures.
 *
 * Local development messages (e.g. "start the Worker on 127.0.0.1:8787") are
 * useful while running `npm run dev`, but must never reach production users.
 * Production builds get neutral copy; error codes are preserved by callers.
 */

/** Returns `devMessage` only in Vite dev mode; otherwise the neutral `prodMessage`. */
export function devOnlyHint(
  prodMessage: string,
  devMessage: string,
  isDev: boolean = Boolean(import.meta.env.DEV),
): string {
  return isDev ? devMessage : prodMessage;
}

/** Neutral copy for a non-JSON (e.g. HTML error page / gateway) response. */
export function serviceUnavailableMessage(status: number): string {
  return `服务暂时不可用（HTTP ${status}），请稍后重试。`;
}

/** Neutral copy for a failed network request (fetch threw before a response arrived). */
export const NETWORK_FAILURE_MESSAGE = '网络连接异常，请检查网络后重试。';
