import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

export type AnchoredSide = 'below' | 'above';

export type AnchoredPos = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  side: AnchoredSide;
};

const VIEW_MARGIN = 8;

/** Fired when shell chrome (sidebar width, etc.) is about to reflow the main column. */
export const SHELL_LAYOUT_EVENT = 'mon-red:shell-layout';

export function notifyShellLayout() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(SHELL_LAYOUT_EVENT));
}

/** Close floating menus when the shell reflows — avoids mid-animation detaches. */
export function useCloseOnShellLayout(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onShell = () => close();
    window.addEventListener(SHELL_LAYOUT_EVENT, onShell);
    return () => window.removeEventListener(SHELL_LAYOUT_EVENT, onShell);
  }, [open, close]);
}

type Opts = {
  minWidth?: number;
  maxWidth?: number;
  /** Flush panel to trigger start (left) or end (right). Never center. */
  align?: 'start' | 'end';
  estimatedHeight?: number;
  /** Panel width = trigger width exactly (filter chips / SelectMenu). */
  matchTriggerWidth?: boolean;
};

/**
 * Fixed panel glued to trigger — root fix for sidebar layout shifts.
 *
 * Why menus drifted over the rail: coords were computed once (or centered), then the
 * aside `width` transition moved the trigger while the panel stayed put.
 *
 * Fix: portal to body + rAF while open + transition/resize/scroll; align flush to
 * trigger (never center). Pair with `notifyShellLayout` / `useCloseOnShellLayout`
 * so open menus dismiss when the sidebar animates.
 */
export function useAnchoredMenuPosition(
  open: boolean,
  triggerRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
  opts?: Opts
) {
  const minWidth = opts?.minWidth ?? 0;
  const maxWidth = opts?.maxWidth ?? 320;
  const align = opts?.align ?? 'start';
  const estimatedHeight = opts?.estimatedHeight ?? 240;
  const matchTriggerWidth = opts?.matchTriggerWidth ?? false;
  const [pos, setPos] = useState<AnchoredPos | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }

    let raf = 0;
    let alive = true;

    const measure = () => {
      if (!alive) return;
      const trigger = triggerRef.current;
      if (!trigger) return;

      const tr = trigger.getBoundingClientRect();
      if (tr.width < 1 && tr.height < 1) return;

      const panel = panelRef.current;
      const measuredH = panel?.offsetHeight || estimatedHeight;
      // Round to device pixels so trigger/panel edges share the same paint grid.
      const triggerW = Math.round(tr.width);
      const triggerL = Math.round(tr.left);
      const triggerR = Math.round(tr.right);
      const triggerTop = Math.round(tr.top);
      const triggerBottom = Math.round(tr.bottom);
      const width = matchTriggerWidth
        ? triggerW
        : Math.min(maxWidth, Math.max(triggerW, minWidth));

      const spaceBelow = window.innerHeight - triggerBottom - VIEW_MARGIN;
      const spaceAbove = triggerTop - VIEW_MARGIN;
      const side: AnchoredSide =
        spaceBelow >= Math.min(measuredH, 160) || spaceBelow >= spaceAbove
          ? 'below'
          : 'above';
      const maxHeight = Math.max(96, side === 'below' ? spaceBelow : spaceAbove);

      // Flush to trigger edges only (centering caused “floating” calendars).
      let left = align === 'end' ? triggerR - width : triggerL;
      if (left + width > window.innerWidth - VIEW_MARGIN) {
        left = Math.max(VIEW_MARGIN, window.innerWidth - VIEW_MARGIN - width);
      }
      if (left < VIEW_MARGIN) left = VIEW_MARGIN;

      // Overlap 1px so shared border with trigger reads as one continuous edge.
      const top =
        side === 'below'
          ? triggerBottom - 1
          : Math.max(VIEW_MARGIN, triggerTop - Math.min(measuredH, maxHeight) + 1);

      setPos((prev) => {
        const next: AnchoredPos = { top, left, width, maxHeight, side };
        if (
          prev &&
          Math.abs(prev.top - next.top) < 0.5 &&
          Math.abs(prev.left - next.left) < 0.5 &&
          Math.abs(prev.width - next.width) < 0.5 &&
          Math.abs(prev.maxHeight - next.maxHeight) < 0.5 &&
          prev.side === next.side
        ) {
          return prev;
        }
        return next;
      });
    };

    const tick = () => {
      measure();
      raf = window.requestAnimationFrame(tick);
    };

    measure();
    raf = window.requestAnimationFrame(tick);

    const onLayout = () => measure();
    window.addEventListener('resize', onLayout);
    window.addEventListener('scroll', onLayout, true);
    document.addEventListener('transitionrun', onLayout, true);
    document.addEventListener('transitionend', onLayout, true);

    return () => {
      alive = false;
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onLayout);
      window.removeEventListener('scroll', onLayout, true);
      document.removeEventListener('transitionrun', onLayout, true);
      document.removeEventListener('transitionend', onLayout, true);
    };
  }, [open, triggerRef, panelRef, minWidth, maxWidth, align, estimatedHeight, matchTriggerWidth]);

  return pos;
}
