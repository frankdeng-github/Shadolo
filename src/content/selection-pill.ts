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
    height: 34px;
    padding: 0 14px 0 11px;
    border-radius: 999px;
    border: none;
    background: #2EC4B6;
    color: #FFFFFF;
    font-family: 'Plus Jakarta Sans', 'Nunito', 'PingFang SC', -apple-system, BlinkMacSystemFont, sans-serif;
    font-size: 12.5px;
    font-weight: 700;
    letter-spacing: -0.01em;
    box-shadow: 0 3px 0 #209C90, 0 8px 20px rgba(32, 156, 144, 0.28);
    cursor: pointer;
    user-select: none;
    transform-origin: center bottom;
    opacity: 1;
    transform: translateY(0) scale(1);
    transition:
      transform 130ms cubic-bezier(0.34, 1.56, 0.64, 1),
      box-shadow 120ms ease,
      opacity 140ms cubic-bezier(0.23, 1, 0.32, 1);
  }
  .pill[data-entering="true"] {
    opacity: 0;
    transform: translateY(3px) scale(0.94);
  }
  .pill:active {
    transform: translateY(2px) scale(0.98);
    box-shadow: 0 1px 0 #209C90, 0 4px 10px rgba(32, 156, 144, 0.22);
  }
  @media (hover: hover) and (pointer: fine) {
    .pill:hover {
      transform: translateY(-1px) scale(1.02);
      box-shadow: 0 4px 0 #209C90, 0 10px 22px rgba(32, 156, 144, 0.32);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .pill { transition: opacity 120ms ease; }
    .pill[data-entering="true"],
    .pill:hover,
    .pill:active { transform: none; }
  }
  .glyph {
    width: 15px;
    height: 15px;
    color: #FFFFFF;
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
