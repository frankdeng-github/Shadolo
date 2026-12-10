/**
 * Shared lightweight logger for best-effort cleanup and non-fatal fallback paths.
 * Avoids empty catch blocks while keeping production console noise minimal.
 */
export function logIgnoredError(context: string, err: unknown): void {
  if (typeof console === 'undefined') return;
  const detail = err instanceof Error ? err.message : String(err);
  if (typeof console.debug === 'function') {
    console.debug(`[Shadolo:${context}] ${detail}`);
  }
}
