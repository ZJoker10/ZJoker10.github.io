declare global {
  interface Window {
    goatcounter?: {
      count?: (opts: { path: string; title?: string; event?: boolean }) => void;
    };
  }
}

/**
 * Cookieless analytics via GoatCounter. Loaded only when
 * `analytics.goatcounterCode` is non-empty in content/profile.json.
 * Events are sent with `event: true`; no cookies, no fingerprinting.
 */
export function trackEvent(path: string, title?: string): void {
  try {
    window.goatcounter?.count?.({ path, title: title ?? path, event: true });
  } catch {
    /* analytics must never break the site */
  }
}

/** Delegated click tracking for anything carrying `data-gc="event-name"`. */
export function initAnalytics(): void {
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element | null;
      const el = target?.closest?.('[data-gc]');
      if (!el) return;
      const name = el.getAttribute('data-gc');
      if (!name) return;
      trackEvent(name, el.getAttribute('data-gc-title') ?? undefined);
    },
    { capture: true },
  );
}
