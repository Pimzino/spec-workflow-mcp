export type Placement = 'bottom-start' | 'bottom-end' | 'top';

/** Puts a fixed element next to an anchor, flips it when there is no room, and keeps it on screen. */
export function place(float: HTMLElement, anchor: DOMRect, placement: Placement, gap = 6) {
  const { offsetWidth: w, offsetHeight: h } = float;
  const above = placement === 'top';
  const fitsBelow = anchor.bottom + gap + h <= innerHeight - 8;
  const fitsAbove = anchor.top - gap - h >= 8;
  const goAbove = above ? fitsAbove || !fitsBelow : !fitsBelow && fitsAbove;
  const top = goAbove ? anchor.top - gap - h : anchor.bottom + gap;

  const rtl = document.documentElement.dir === 'rtl';
  const alignLeft = (placement === 'bottom-start') !== rtl;
  let left = alignLeft ? anchor.left : anchor.right - w;
  if (above) left = anchor.left + (anchor.width - w) / 2;

  float.style.top = `${Math.max(8, Math.min(top, innerHeight - h - 8))}px`;
  float.style.left = `${Math.max(8, Math.min(left, innerWidth - w - 8))}px`;
  float.dataset.placed = '';
}

/** Below all choices of a group, so an explanation never covers one of them or the text above. */
export function placeExplanation(float: HTMLElement, button: Element) {
  const { left, width } = button.getBoundingClientRect();
  const { top, height } = button.closest('[role=group]')!.getBoundingClientRect();
  place(float, new DOMRect(left, top, width, height), 'bottom-start', 4);
}
