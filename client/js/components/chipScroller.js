// Reusable horizontally scrollable chip row.
//
//   chipScroller(node)          → enhances a container of .chip elements (idempotent)
//   centerChip(node, chip)      → scrolls a chip to the middle of its row
//
// - Touch: native momentum scrolling (no JS), so a bottom sheet's vertical scroll still works.
// - Mouse: drag-to-scroll (a real drag never triggers a chip click) and a vertical wheel
//   scrolls horizontally — but at either end the wheel is handed back to the page/sheet.
// - Keyboard: focus always stays visible; Left/Right move between chips (radiogroups keep
//   their own arrow-key selection behaviour).
// - Edge fades show only where more chips are hidden (.fade-start / .fade-end).
import { prefersReducedMotion } from '../ui.js';

const enhanced = new WeakSet();
const DRAG_THRESHOLD = 6; // px before a press becomes a drag

/** Centers `chip` inside `node` without scrolling any vertical ancestor (unlike scrollIntoView). */
export function centerChip(node, chip, { smooth = true } = {}) {
  // Skip while hidden/not laid out (clientWidth 0 would compute a bogus offset)
  if (!node || !chip || node.clientWidth === 0 || node.scrollWidth <= node.clientWidth) return;
  const left = chip.offsetLeft - (node.clientWidth - chip.offsetWidth) / 2;
  node.scrollTo({ left: Math.max(0, left), behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
}

export function chipScroller(node) {
  if (!node || enhanced.has(node)) return node;
  enhanced.add(node);
  node.classList.add('chip-scroller');

  // ---- edge fades ------------------------------------------------------------
  const updateFades = () => {
    const max = node.scrollWidth - node.clientWidth;
    node.classList.toggle('fade-start', node.scrollLeft > 2);
    node.classList.toggle('fade-end', max > 2 && node.scrollLeft < max - 2);
  };
  node.addEventListener('scroll', updateFades, { passive: true });
  new ResizeObserver(updateFades).observe(node);
  new MutationObserver(updateFades).observe(node, { childList: true });

  // ---- mouse wheel: vertical wheel → horizontal scroll ---------------------------
  node.addEventListener('wheel', (e) => {
    const max = node.scrollWidth - node.clientWidth;
    if (max <= 0 || e.ctrlKey) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // trackpad sideways swipe: native
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? node.clientWidth : 1);
    if ((delta < 0 && node.scrollLeft <= 0) || (delta > 0 && node.scrollLeft >= max - 1)) return; // let the page scroll
    e.preventDefault();
    node.scrollLeft += delta;
  }, { passive: false });

  // ---- mouse drag-to-scroll ----------------------------------------------------
  let press = null;
  let suppressClick = false;
  node.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return; // touch/pen use native scrolling
    press = { x: e.clientX, left: node.scrollLeft, id: e.pointerId, dragging: false };
  });
  node.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) return;
    const dx = e.clientX - press.x;
    if (!press.dragging) {
      if (Math.abs(dx) < DRAG_THRESHOLD) return;
      press.dragging = true;
      node.setPointerCapture(e.pointerId);
      node.classList.add('dragging');
    }
    node.scrollLeft = press.left - dx;
  });
  const endPress = (e) => {
    if (!press || (e && e.pointerId !== press.id)) return;
    if (press.dragging) {
      suppressClick = true; // the click that follows a drag must not select a chip
      setTimeout(() => { suppressClick = false; }, 0);
      node.classList.remove('dragging');
    }
    press = null;
  };
  node.addEventListener('pointerup', endPress);
  node.addEventListener('pointercancel', endPress);
  node.addEventListener('lostpointercapture', endPress);
  node.addEventListener('click', (e) => {
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    }
  }, true);
  node.addEventListener('dragstart', (e) => e.preventDefault()); // no ghost-image drag of links/emoji

  // ---- keyboard --------------------------------------------------------------
  // Keyboard focus only (:focus-visible). Re-centering on a tap/click would move the row
  // between pointerdown and click, so the click would land on a different element.
  node.addEventListener('focusin', (e) => {
    const chip = e.target.closest('.chip');
    if (chip && e.target.matches(':focus-visible')) centerChip(node, chip, { smooth: false });
  });
  if (node.getAttribute('role') !== 'radiogroup') {
    node.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const chips = [...node.querySelectorAll('.chip')].filter((c) => !c.disabled);
      const i = chips.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      chips[Math.max(0, Math.min(chips.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))].focus();
    });
  }

  requestAnimationFrame(updateFades);
  return node;
}
