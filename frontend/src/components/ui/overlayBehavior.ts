import { useEffect, useRef } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute('disabled') && el.tabIndex !== -1 && el.offsetParent !== null
  );
}

type OverlayOptions = {
  /** Lock document scroll while open (modals/drawers). Off for menus. */
  scrollLock?: boolean;
  /** Trap Tab inside the panel. */
  focusTrap?: boolean;
};

/**
 * Escape, optional focus trap / restore, optional body scroll lock.
 * Use full options for Modal / SlideDrawer / FilterSheet; menus use scrollLock:false.
 *
 * Focus-on-open runs only when `open` flips to true — never on parent re-renders
 * (e.g. typing in a controlled input). `onClose` is read from a ref so Escape
 * always calls the latest handler without retriggering the effect.
 */
export function useOverlayBehavior(
  open: boolean,
  onClose: () => void,
  panelRef: React.RefObject<HTMLElement | null>,
  options: OverlayOptions = {}
) {
  const { scrollLock = true, focusTrap = true } = options;
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const prevOverflow = document.body.style.overflow;
    if (scrollLock) document.body.style.overflow = 'hidden';

    const panel = panelRef.current;
    if (focusTrap) {
      const focusables = panel ? getFocusable(panel) : [];
      const initial = focusables[0] ?? panel;
      window.requestAnimationFrame(() => initial?.focus?.());
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (!focusTrap || e.key !== 'Tab' || !panel) return;
      const nodes = getFocusable(panel);
      if (nodes.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !panel.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !panel.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (scrollLock) document.body.style.overflow = prevOverflow;
      previousFocus.current?.focus?.();
    };
    // Intentionally omit `onClose`: identity changes every parent render and would
    // steal focus (one keystroke → blur → need to click again).
  }, [open, panelRef, scrollLock, focusTrap]);
}
