export interface TrapOptions {
  onEscape?: () => void;
  initialFocus?: HTMLElement | null;
}

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'canvas[tabindex]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement || el.getClientRects().length > 0,
  );
}

/**
 * Keep Tab focus inside `root` while open. Returns a release function that
 * removes listeners and restores the previously focused element.
 */
export function trapFocus(root: HTMLElement, opts: TrapOptions = {}): () => void {
  const previous = (document.activeElement as HTMLElement | null) ?? null;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      opts.onEscape?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusableIn(root);
    if (items.length === 0) {
      event.preventDefault();
      root.focus();
      return;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (!active || active === first || !root.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  document.addEventListener('keydown', onKeyDown, true);

  const target = opts.initialFocus ?? focusableIn(root)[0] ?? root;
  // Delay one frame so CSS transitions (visibility) have applied.
  requestAnimationFrame(() => {
    if (document.contains(target)) target.focus({ preventScroll: true });
  });

  return () => {
    document.removeEventListener('keydown', onKeyDown, true);
    if (previous && document.contains(previous)) {
      previous.focus({ preventScroll: true });
    }
  };
}
