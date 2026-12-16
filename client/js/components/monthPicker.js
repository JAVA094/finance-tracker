import { el, icon } from '../ui.js';
import { monthLabel, shiftMonth, currentMonth } from '../format.js';

/** Prev / next month control. onChange(month) fires with "YYYY-MM". */
export function monthPicker(initial, onChange) {
  let month = initial;
  const label = el('span', { class: 'label', aria: { live: 'polite' }, text: monthLabel(month) });
  const next = el('button', { type: 'button', class: 'btn btn-ghost btn-icon', aria: { label: 'Next month' }, onClick: () => go(1) }, icon('bi-chevron-right'));
  const go = (n) => {
    month = shiftMonth(month, n);
    label.textContent = monthLabel(month);
    next.disabled = month >= currentMonth();
    onChange(month);
  };
  next.disabled = month >= currentMonth();
  return el('div', { class: 'month-picker', role: 'group', aria: { label: 'Month' } },
    el('button', { type: 'button', class: 'btn btn-ghost btn-icon', aria: { label: 'Previous month' }, onClick: () => go(-1) }, icon('bi-chevron-left')),
    label, next);
}
