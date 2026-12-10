import React from 'react';
import { normalizeMistakeWord } from '../../../../core/mistakes';

/**
 * Highlights occurrences of `focusWord` within a sentence using normalized token matching.
 * Shared across PracticeStage and MistakeNotebookTab.
 */
export function renderHighlightedFocusWord(text: string, focusWord?: string): React.ReactNode {
  if (!focusWord) return text;
  const target = normalizeMistakeWord(focusWord);
  if (!target) return text;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, idx) =>
    normalizeMistakeWord(part) === target ? (
      <mark
        key={idx}
        className="rounded px-1 py-0.5"
        style={{
          backgroundColor: 'var(--semantic-close-soft)',
          color: 'var(--semantic-close)',
        }}
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}
