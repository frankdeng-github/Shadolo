import type { RuntimeMessage } from '../core/types';
import { detectLanguageFromText } from '../core/segmentation';

const SVG_NS = 'http://www.w3.org/2000/svg';

const PILL_CSS = `
  :host { all: initial; }
  .pill {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px 0 10px;
    border-radius: 999px;
    border: 1px solid rgba(243, 242, 238, 0.16);
    background: #191918;
    color: #F6F5F1;
    font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;
    font-size: 12.5px;
    font-weight: 500;
    letter-spacing: -0.01em;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
    cursor: pointer;
    user-select: none;
    transform-origin: center bottom;
    opacity: 1;
    transform: scale(1);
    transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), opacity 140ms cubic-bezier(0.23, 1, 0.32, 1);
  }
  .pill[data-entering="true"] {
    opacity: 0;
    transform: scale(0.95);
  }
  .pill:active {
    transform: scale(0.97);
  }
  @media (hover: hover) and (pointer: fine) {
    .pill:hover {
      background: #282825;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .pill { transition: opacity 120ms ease; }
    .pill[data-entering="true"] { transform: none; }
  }
  .glyph {
    width: 14px;
    height: 14px;
    color: #5C88FF;
    flex-shrink: 0;
  }
`;

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

/**
 * Builds the floating "Shadow" trigger button using Trusted-Types-safe DOM APIs (zero innerHTML).
 */
export function buildShadowPillButton(doc: Document = document): HTMLButtonElement {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'pill';

  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'glyph');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');

  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4');
  svg.appendChild(path);

  const label = doc.createElement('span');
  label.textContent = 'Shadow';

  btn.append(svg, label);
  return btn;
}

interface SelectionPillController {
  mount: () => void;
  destroy: () => void;
}

export function createSelectionPillController(
  sendMessage: (msg: RuntimeMessage) => void = (msg) => {
    void chrome.runtime.sendMessage(msg);
  },
): SelectionPillController {
  let pillHost: HTMLDivElement | null = null;
  let pillBtn: HTMLButtonElement | null = null;
  let selectedTextCache = '';

  const hidePill = () => {
    if (pillHost) pillHost.style.display = 'none';
    selectedTextCache = '';
  };

  const ensurePill = (): HTMLButtonElement => {
    if (pillHost && pillBtn && document.contains(pillHost)) return pillBtn;

    const host = document.createElement('div');
    host.id = 'shadolo-selection-host';
    host.style.cssText =
      'position:fixed;z-index:2147483647;top:0;left:0;pointer-events:none;display:none;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = PILL_CSS;

    const btn = buildShadowPillButton(document);
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = selectedTextCache;
      hidePill();
      if (!text) return;
      const lang = detectLanguageFromText(text, document.documentElement.lang?.trim() || 'en-US');
      sendMessage({
        type: 'SHADOLO_TRIGGER_SHADOW',
        payload: {
          sourceKind: 'selection',
          sourceUrl: location.href,
          sourceTitle: document.title || location.hostname,
          lang,
          rawText: text,
        },
      });
    });

    shadow.append(style, btn);
    document.documentElement.appendChild(host);
    pillHost = host;
    pillBtn = btn;
    return btn;
  };

  const onMouseUp = (ev: MouseEvent) => {
    if (ev.button !== 0 || isEditableTarget(ev.target)) return;
    if (pillHost && ev.composedPath().includes(pillHost)) return;

    requestAnimationFrame(() => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() ?? '';
      if (text.length < 3 || text.length > 1400 || !sel || sel.rangeCount === 0) {
        hidePill();
        return;
      }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        hidePill();
        return;
      }

      selectedTextCache = text;
      const btn = ensurePill();
      if (!pillHost) return;

      const left = Math.max(12, Math.min(window.innerWidth - 110, rect.left + rect.width / 2 - 44));
      const top = rect.top > 48 ? rect.top - 40 : rect.bottom + 8;

      pillHost.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
      btn.dataset.entering = 'true';
      pillHost.style.display = 'block';
      requestAnimationFrame(() => {
        btn.dataset.entering = 'false';
      });
    });
  };

  const onMouseDown = (ev: MouseEvent) => {
    if (pillHost && !ev.composedPath().includes(pillHost)) {
      hidePill();
    }
  };

  return {
    mount() {
      document.addEventListener('mouseup', onMouseUp, { passive: true });
      document.addEventListener('mousedown', onMouseDown, { passive: true });
      window.addEventListener('scroll', hidePill, { passive: true });
    },
    destroy() {
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('scroll', hidePill);
      pillHost?.remove();
      pillHost = null;
      pillBtn = null;
    },
  };
}
