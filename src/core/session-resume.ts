import type { SessionProgressRecord } from './types';
import { canonicalizeBilibiliWatchUrl, isBilibiliWatchUrl } from './bilibili-subtitles';

/**
 * Canonicalize a video or webpage URL so resuming the same YouTube/Netflix/Bilibili video
 * with different transient query params (`&t=`, `&list=`, `&pp=`, hashes) matches reliably.
 */
export function normalizeSessionUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();

    // YouTube watch / shorts / youtu.be
    if (host.includes('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return `https://www.youtube.com/watch?v=${v}`;
      const shortsMatch = parsed.pathname.match(/^\/shorts\/([^/?#]+)/);
      if (shortsMatch?.[1]) return `https://www.youtube.com/shorts/${shortsMatch[1]}`;
    }
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) return `https://www.youtube.com/watch?v=${id}`;
    }

    // Netflix watch/<id>
    if (host.includes('netflix.com')) {
      const watchMatch = parsed.pathname.match(/^\/watch\/(\d+)/);
      if (watchMatch?.[1]) return `https://www.netflix.com/watch/${watchMatch[1]}`;
    }

    // Bilibili video / bangumi / cheese / list (preserves ?p=N for multi-part videos)
    if (host.includes('bilibili.com') && isBilibiliWatchUrl(trimmed)) {
      return canonicalizeBilibiliWatchUrl(trimmed);
    }

    // Generic web article: strip hash and common tracking params
    parsed.hash = '';
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (key.startsWith('utm_') || key === 'fbclid' || key === 'gclid' || key === 'spm') {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return trimmed;
  }
}

/**
 * Build the best URL for reopening a closed session (adds `&t=<sec>s` for YouTube, `&t=<sec>` for Bilibili).
 */
export function buildResumeTargetUrl(record: SessionProgressRecord): string {
  const base = normalizeSessionUrl(record.sourceUrl) || record.sourceUrl;
  const sec = record.currentTimeMs ? Math.floor(record.currentTimeMs / 1000) : 0;
  if (record.sourceKind === 'youtube' && sec >= 2) {
    try {
      const u = new URL(base);
      if (u.pathname === '/watch' && u.searchParams.get('v')) {
        u.searchParams.set('t', `${sec}s`);
        return u.toString();
      }
    } catch {
      return base;
    }
  }
  if (record.sourceKind === 'bilibili' && sec >= 2) {
    try {
      const u = new URL(base);
      if (u.hostname.toLowerCase().includes('bilibili.com')) {
        u.searchParams.set('t', String(sec));
        return u.toString();
      }
    } catch {
      return base;
    }
  }
  return base;
}

/**
 * Deduplicate session history by canonical URL, keeping the most recently updated entry per material.
 */
export function dedupeRecentSessions(
  records: SessionProgressRecord[],
  maxCount = 4,
): SessionProgressRecord[] {
  const sorted = [...records]
    .filter((r) => r.totalUnits > 0 && r.sourceKind !== 'vault')
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const seen = new Set<string>();
  const out: SessionProgressRecord[] = [];
  for (const item of sorted) {
    const key =
      item.sourceUrl && item.sourceUrl !== 'shadolo://scratchpad'
        ? normalizeSessionUrl(item.sourceUrl)
        : `id:${item.sessionId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function formatRelativeTime(updatedAt: number, isEn: boolean, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - updatedAt) / 1000));
  if (diffSec < 60) return isEn ? 'Just now' : '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return isEn ? `${diffMin}m ago` : `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return isEn ? `${diffHr}h ago` : `${diffHr} 小时前`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return isEn ? 'Yesterday' : '昨天';
  if (diffDay < 30) return isEn ? `${diffDay}d ago` : `${diffDay} 天前`;
  return new Date(updatedAt).toLocaleDateString();
}
