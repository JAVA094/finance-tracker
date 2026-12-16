import { api } from '../api.js';
import { store } from '../state.js';
import { el, icon, field, openModal, confirmDialog, toast, toastError, skeletonList, emptyState } from '../ui.js';
import { money, shortDate, todayIso, METHODS, currencySymbol } from '../format.js';
import { validateAmount, validateDate } from '../validators.js';

function ruleForm(onDone) {
  let type = 'expense';
  const amount = field({ label: `Amount (${currencySymbol()})`, name: 'amount', attrs: { inputmode: 'decimal', required: true, autocomplete: 'off' } });
  const cat = field({ label: 'Category', name: 'categoryId', type: 'select' });
  const fillCats = () => cat.input.replaceChildren(...store.get('categories').filter((c) => c.type === type && !c.isSystem).map((c) => el('option', { value: c.id, text: `${c.emoji} ${c.name}` })));
  const typeSeg = el('div', { class: 'segmented type-toggle mb-3', role: 'radiogroup', aria: { label: 'Type' } },
    ['expense', 'income'].map((t) => el('button', { type: 'button', role: 'radio', dataset: { value: t }, aria: { checked: String(t === type) }, onClick: () => {
      type = t;
      typeSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === t)));
      fillCats();
    } }, t === 'expense' ? 'Expense' : 'Income')));
  fillCats();
  const freq = field({ label: 'Repeats', name: 'frequency', type: 'select' });
  freq.input.append(el('option', { value: 'monthly', text: 'Every month' }), el('option', { value: 'weekly', text: 'Every week' }));
  const method = field({ label: 'Paid with', name: 'method', type: 'select' });
  Object.entries(METHODS).forEach(([v, m]) => method.input.append(el('option', { value: v, text: `${m.emoji} ${m.label}` })));
  const start = field({ label: 'First date', name: 'startDate', type: 'date', value: todayIso() });
  const note = field({ label: 'Name', name: 'note', attrs: { maxlength: '200', placeholder: 'e.g. Netflix, Rent, Salary', autocomplete: 'off' } });
  openModal({
    title: 'New recurring transaction',
    body: el('div', {}, typeSeg, note.node, amount.node,
      el('div', { class: 'row g-2' }, el('div', { class: 'col-6' }, cat.node), el('div', { class: 'col-6' }, freq.node)),
      el('div', { class: 'row g-2' }, el('div', { class: 'col-6' }, method.node), el('div', { class: 'col-6' }, start.node)),
      el('p', { class: 'small muted mb-0', text: 'Past-due occurrences since the first date are added automatically.' })),
    submitLabel: 'Create',
    onSubmit: async () => {
      const details = [];
      const aErr = validateAmount(amount.input.value);
      if (aErr) details.push({ field: 'amount', issue: aErr.replace(/^Amount /, '').toLowerCase() });
      const dErr = validateDate(start.input.value);
      if (dErr) details.push({ field: 'startDate', issue: dErr.toLowerCase() });
      if (details.length) { const e = new Error('Please fix the highlighted fields'); e.details = details; throw e; }
      await api.post('/recurring', {
        type, amount: amount.input.value.replace(',', '.'), categoryId: Number(cat.input.value), method: method.input.value,
        frequency: freq.input.value, startDate: start.input.value, note: note.input.value.trim() || null,
      });
      toast('Recurring transaction created 🔁');
      store.emit('tx:changed', { action: 'create' });
      onDone();
    },
  });
}

export async function render(view) {
  const list = el('div', { class: 'card-list-group' });
  view.append(
    el('div', { class: 'page-head' },
      el('div', {}, el('h1', { text: 'Recurring' }), el('p', { class: 'muted mb-0 small', text: 'Subscriptions, rent, salary — logged for you automatically.' })),
      el('button', { type: 'button', class: 'btn btn-primary', onClick: () => ruleForm(load) }, icon('bi-plus-lg'), 'New rule')),
    list);

  async function load() {
    list.replaceChildren(skeletonList(4));
    try {
      const { data } = await api.get('/recurring');
      if (!data.length) {
        list.replaceChildren(emptyState('🔁', 'No recurring transactions', 'Add your salary, rent or subscriptions once — Flowly logs them on schedule.', el('button', { class: 'btn btn-primary', onClick: () => ruleForm(load) }, 'Add one')));
        return;
      }
      const monthly = data.filter((r) => r.active).reduce((s, r) => s + (r.type === 'expense' ? -1 : 1) * r.amount * (r.frequency === 'weekly' ? 52 / 12 : 1), 0);
      list.replaceChildren(
        el('p', { class: 'muted small px-2 pt-2 mb-1 num', text: `Net effect ≈ ${money(monthly, { sign: true })} per month` }),
        ...data.map((r) => {
          const toggle = el('input', { class: 'form-check-input', type: 'checkbox', role: 'switch', checked: r.active, aria: { label: `${r.note || r.categoryName} active` } });
          toggle.addEventListener('change', async () => {
            try {
              await api.patch(`/recurring/${r.id}`, { active: toggle.checked });
              toast(toggle.checked ? 'Resumed ▶️' : 'Paused ⏸️');
              if (toggle.checked) store.emit('tx:changed', { action: 'create' });
              load();
            } catch (err) { toggle.checked = !toggle.checked; toastError(err); }
          });
          return el('div', { class: 'tx-item', style: { opacity: r.active ? 1 : 0.55 } },
            el('span', { class: 'tx-emoji', vars: { '--cat': r.categoryColor }, 'aria-hidden': 'true', text: r.categoryEmoji }),
            el('span', { class: 'tx-main' },
              el('span', { class: 'tx-title d-block', text: r.note || r.categoryName }),
              el('span', { class: 'tx-sub' }, icon('bi-arrow-repeat'), el('span', { text: r.frequency === 'weekly' ? 'Weekly' : 'Monthly' }), el('span', { text: '·' }),
                el('span', { text: r.active ? `Next ${shortDate(r.nextRun)}` : 'Paused' }), el('span', { text: '·' }), el('span', { text: `${r.runsCount} logged` }))),
            el('span', { class: `tx-amount me-2 ${r.type === 'income' ? 'text-income' : ''}`, text: money(r.type === 'expense' ? -r.amount : r.amount, { sign: true }) }),
            el('div', { class: 'form-check form-switch m-0 d-flex align-items-center', style: { minHeight: '44px' } }, toggle),
            el('button', { type: 'button', class: 'btn btn-ghost btn-icon btn-sm', aria: { label: `Delete ${r.note || r.categoryName}` }, onClick: async () => {
              if (!(await confirmDialog('Stop and delete this rule? Already-logged transactions are kept.', { title: 'Delete recurring rule?' }))) return;
              try { await api.del(`/recurring/${r.id}`); toast('Rule deleted'); load(); } catch (err) { toastError(err); }
            } }, icon('bi-trash3')));
        }));
    } catch (err) {
      list.replaceChildren(emptyState('😵', 'Couldn’t load recurring rules', err.message));
    }
  }
  await load();
}
