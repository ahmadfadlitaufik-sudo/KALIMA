import { useEffect } from 'react';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

const isOverlay = (el: Element): el is HTMLElement =>
  el instanceof HTMLElement &&
  el.classList.contains('fixed') &&
  el.classList.contains('inset-0') &&
  el.getAttribute('aria-hidden') !== 'true' &&
  el.getAttribute('data-no-modal') === null;

const visibleOverlays = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>('.fixed.inset-0')).filter(
    (el) => isOverlay(el) && el.isConnected,
  );

let idCounter = 0;

/** Memberi semantik dialog pada panel di dalam lapisan modal. */
const annotate = (overlay: HTMLElement): void => {
  if (overlay.dataset.modalA11y === '1') return;
  overlay.dataset.modalA11y = '1';
  const panel = (overlay.firstElementChild as HTMLElement | null) ?? overlay;
  if (!panel.hasAttribute('role')) {
    panel.setAttribute('role', 'dialog');
  }
  if (!panel.hasAttribute('aria-modal')) {
    panel.setAttribute('aria-modal', 'true');
  }
  if (!panel.hasAttribute('aria-label') && !panel.hasAttribute('aria-labelledby')) {
    const heading = panel.querySelector<HTMLElement>('h1,h2,h3');
    if (heading) {
      if (!heading.id) heading.id = `modal-title-${++idCounter}`;
      panel.setAttribute('aria-labelledby', heading.id);
    }
  }
  if (!panel.hasAttribute('tabindex')) {
    panel.setAttribute('tabindex', '-1');
  }
};

/**
 * Pola dialog untuk semua modal: peran + nama bagi pembaca layar, Esc menutup
 * lapisan teratas (sama dengan klik latar), Tab terkurung di dalam modal,
 * dan fokus kembali ke pemicu saat modal ditutup. Modal yang tidak boleh
 * ditutup dengan klik latar (tanpa onClick) tidak ikut tertutup oleh Esc.
 */
export const ModalA11y: React.FC = () => {
  useEffect(() => {
    const returnFocus = new Map<HTMLElement, HTMLElement | null>();

    const sync = () => {
      const overlays = visibleOverlays();
      const known = new Set(returnFocus.keys());
      overlays.forEach((overlay) => {
        annotate(overlay);
        if (!known.has(overlay)) {
          const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          returnFocus.set(overlay, previous);
          const panel = (overlay.firstElementChild as HTMLElement | null) ?? overlay;
          if (!overlay.contains(document.activeElement)) {
            const first = panel.querySelector<HTMLElement>(FOCUSABLE);
            (first ?? panel).focus({ preventScroll: true });
          }
        }
      });
      known.forEach((overlay) => {
        if (!overlays.includes(overlay)) {
          const target = returnFocus.get(overlay);
          returnFocus.delete(overlay);
          if (target && target.isConnected && !document.querySelector('.fixed.inset-0 [role="dialog"]:focus-within')) {
            target.focus({ preventScroll: true });
          }
        }
      });
    };

    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    sync();

    const onKeyDown = (event: KeyboardEvent) => {
      const overlays = visibleOverlays();
      const top = overlays[overlays.length - 1];
      if (!top) return;

      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.stopPropagation();
        const closeButton = top.querySelector<HTMLElement>('[data-modal-close]');
        if (closeButton) {
          closeButton.click();
        } else {
          top.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        }
        return;
      }

      if (event.key === 'Tab') {
        const focusables = Array.from(top.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
          (el) => el.offsetParent !== null,
        );
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (!top.contains(active)) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && (active === first || active === top.firstElementChild)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  return null;
};
