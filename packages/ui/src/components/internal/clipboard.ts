/**
 * Copies text with the async Clipboard API when it is available (secure contexts), falling back to a hidden
 * textarea and document.execCommand('copy') for older or insecure contexts. Rejects when neither works.
 */
export type CopyMethod = 'clipboard' | 'fallback';

function fallbackCopy(text: string): boolean {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const selection = document.getSelection();
  const savedRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '0';
  area.style.width = '1px';
  area.style.height = '1px';
  area.style.opacity = '0';
  document.body.appendChild(area);
  let copied = false;
  try {
    area.select();
    area.setSelectionRange(0, text.length);
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    area.remove();
    if (selection) {
      selection.removeAllRanges();
      if (savedRange) selection.addRange(savedRange);
    }
    previouslyFocused?.focus({ preventScroll: true });
  }
  return copied;
}

export async function copyText(text: string): Promise<CopyMethod> {
  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  const secure = typeof window === 'undefined' || window.isSecureContext !== false;
  if (clipboard && typeof clipboard.writeText === 'function' && secure) {
    try {
      await clipboard.writeText(text);
      return 'clipboard';
    } catch {
      // Permission denied or document not focused: try the legacy path below.
    }
  }
  if (fallbackCopy(text)) return 'fallback';
  throw new Error('Copying is not available in this browser.');
}
