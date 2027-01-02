/**
 * Copy text to the clipboard. navigator.clipboard only exists in secure
 * contexts, so plain HTTP origins such as a LAN IP use a textarea fallback.
 * Resolves to true when the text was copied.
 */
export async function copyText(text) {
  const value = String(text ?? '');
  if (!value) return false;

  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Permission denied or document not focused. Try the fallback below.
    }
  }
  return copyWithTextarea(value);
}

function copyWithTextarea(value) {
  const active = document.activeElement;
  const selection = window.getSelection?.();
  const previousRanges = [];
  for (let i = 0; i < (selection?.rangeCount || 0); i += 1) {
    previousRanges.push(selection.getRangeAt(i));
  }

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-hidden', 'true');
  textarea.tabIndex = -1;
  Object.assign(textarea.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    width: '1px',
    height: '1px',
    opacity: '0',
    fontSize: '16px',
    userSelect: 'text',
    pointerEvents: 'none'
  });

  // Stay inside an open dialog so a focus trap cannot steal the selection.
  const host = active?.closest?.('dialog, [role="dialog"]') || document.body;
  host.appendChild(textarea);

  let copied = false;
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    copied = document.execCommand('copy') === true;
  } catch {
    copied = false;
  } finally {
    textarea.remove();
    active?.focus?.({ preventScroll: true });
    if (selection) {
      selection.removeAllRanges();
      previousRanges.forEach((range) => selection.addRange(range));
    }
  }
  return copied;
}

/** Select the contents of an input or text element for a manual copy. */
export function selectForManualCopy(element) {
  if (!element) return;
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    element.focus({ preventScroll: true });
    element.select();
    element.setSelectionRange(0, element.value.length);
    return;
  }
  const selection = window.getSelection?.();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
}
