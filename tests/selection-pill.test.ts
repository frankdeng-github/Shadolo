import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeMessage } from '../src/core/types';
import {
  buildShadowPillButton,
  createSelectionPillController,
  isEditableTarget,
} from '../src/content/selection-pill';

describe('selection-pill DOM safety and interaction', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('builds the Shadow button via safe DOM APIs with SVG glyph and label', () => {
    const btn = buildShadowPillButton(document);
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.type).toBe('button');
    expect(btn.className).toBe('pill');

    const svg = btn.querySelector('svg');
    const path = svg?.querySelector('path');
    const label = btn.querySelector('span');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(path?.getAttribute('d')).toContain('M4 10v4');
    expect(label?.textContent).toBe('Shadow');
  });

  it('detects editable targets properly', () => {
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const div = document.createElement('div');
    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(textarea)).toBe(true);
    expect(isEditableTarget(div)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it('mounts Shadow DOM pill on text selection and dispatches SHADOLO_TRIGGER_SHADOW on click', () => {
    const sent: RuntimeMessage[] = [];
    const controller = createSelectionPillController((msg) => sent.push(msg));
    controller.mount();

    const p = document.createElement('p');
    p.textContent = 'Practice shadowing every single day.';
    document.body.appendChild(p);

    const fakeRect = {
      left: 100,
      right: 220,
      top: 120,
      bottom: 140,
      width: 120,
      height: 20,
      x: 100,
      y: 120,
      toJSON: () => ({}),
    } as DOMRect;
    const fakeRange = { getBoundingClientRect: () => fakeRect } as Range;
    const fakeSelection = {
      isCollapsed: false,
      rangeCount: 1,
      toString: () => 'Practice shadowing every single day.',
      getRangeAt: () => fakeRange,
      removeAllRanges: vi.fn(),
    } as unknown as Selection;

    vi.spyOn(window, 'getSelection').mockReturnValue(fakeSelection);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    const host = document.getElementById('shadolo-selection-host');
    expect(host).not.toBeNull();
    expect(host?.style.display).toBe('block');

    const pillBtn = host?.shadowRoot?.querySelector('button.pill') as HTMLButtonElement | null;
    expect(pillBtn).not.toBeNull();
    pillBtn?.click();

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: 'SHADOLO_TRIGGER_SHADOW',
      payload: {
        sourceKind: 'selection',
        rawText: 'Practice shadowing every single day.',
      },
    });
    expect(host?.style.display).toBe('none');

    controller.destroy();
  });
});
