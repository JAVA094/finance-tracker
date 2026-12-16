import { api } from '../api.js';
import { store } from '../state.js';
import { el, icon, field, openModal, confirmDialog, toast, toastError, skeletonGrid, emptyState, setBusy } from '../ui.js';
import { money, currentMonth, shiftMonth, currencySymbol } from '../format.js';
import { validateAmount } from '../validators.js';
import { monthPicker } from '../components/monthPicker.js';

const STATUS_TEXT = { ok: 'On track', warning: 'Almost there', over: 'Over budget' };

function budgetForm({ budget, month, available }) {
  const amount = field({ label: `Monthly limit (${currencySymbol()})`, name: 'limitAmount', value: budget ? String(budget.limitAmount) : '', attrs: { inputmode: 'decimal', autocomplete: 'off', required: true, placeholder: 'e.g. 1500000' } });
  const cat = field({ label: 'Category', name: 'categoryId', type: 'select' });
  if (budget) {
    cat.input.append(el('option', { value: budget.categoryId, text: `${budget.categoryEmoji} ${budget.categoryName}` }));
    cat.input.disabled = true;
  } else {
    available.forEach((c) => cat.input.append(el('option', { value: c.id, text: `${c.emoji} ${c.name}` })));
  }
  const body = el('div', {}, cat.node, amount.node);
  openModal({
    title: budget ? `Edit ${budget.categoryName} budget` : 'New budget',
    body,
    submitLabel: budget ? 'Save' : 'Create budget',
    onSubmit: async () => {
      const err = validateAmount(amount.input.value);
      if (err) {
        const e = new Error(err);
        e.details = [{ field: 'limitAmount', issue: err.replace(/^Amount /, '') }];
        throw e;
      }
      await api.put('/budgets', { categoryId: Number(budget ? budget.categoryId : cat.input.value), month, limitAmount: amount.input.value.replace(',', '.') });
      toast(budget ? 'Budget updated' : 'Budget created 🎯');
      store.emit('budgets:changed');
    },
  });
}

export async function render(view, ctx = { isCurrent: () => true }) {
  let month = currentMonth();
  const content = el('div');
  view.append(
    el('div', { class: 'page-head' }, el('h1', { text: 'Budgets' }), monthPicker(month, (m) => { month = m; load(); })),
    content);

  let loadSeq = 0;
  async function load() {
    const my = ++loadSeq; // only the latest month's response may render
    content.replaceChildren(skeletonGrid([['col-12', 110], ['col-12 col-md-6 col-lg-4', 170], ['col-12 col-md-6 col-lg-4', 170], ['col-12 col-md-6 col-lg-4', 170]]));
    try {
      const { data } = await api.get('/budgets', { month });
      if (my !== loadSeq || !ctx.isCurrent()) return;
      const expenseCats = store.get('categories').filter((c) => c.type === 'expense' && !c.isSystem);
      const available = expenseCats.filter((c) => !data.some((b) => b.categoryId === c.id));
      const addBtn = el('button', { type: 'button', class: 'btn btn-primary', disabled: !available.length, onClick: () => budgetForm({ month, available }) }, icon('bi-plus-lg'), 'Add budget');

      if (!data.length) {
        const copyBtn = el('button', { type: 'button', class: 'btn btn-ghost', onClick: async (e) => {
          setBusy(e.currentTarget, true, 'Copying…');
          try {
            const prev = await api.get('/budgets', { month: shiftMonth(month, -1) });
            if (!prev.data.length) { toast('No budgets last month to copy', 'info'); return; }
            await Promise.all(prev.data.map((b) => api.put('/budgets', { categoryId: b.categoryId, month, limitAmount: b.limitAmount })));
            toast(`Copied ${prev.data.length} budgets ✨`);
            load();
          } catch (err) { toastError(err); } finally { setBusy(e.currentTarget, false); }
        } }, icon('bi-copy'), 'Copy last month');
        content.replaceChildren(el('div', { class: 'card-bento' }, emptyState('🎯', 'No budgets for this month', 'Set a limit per category. We’ll warn you at 80% and flag anything over 100%.', el('div', { class: 'd-flex gap-2 justify-content-center flex-wrap' }, addBtn, copyBtn))));
        return;
      }

      const totalLimit = data.reduce((s, b) => s + b.limitAmount, 0);
      const totalSpent = data.reduce((s, b) => s + b.spent, 0);
      const pct = totalLimit ? Math.round((totalSpent / totalLimit) * 1000) / 10 : 0;
      const totalStatus = pct >= 100 ? 'over' : pct >= 80 ? 'warning' : 'ok';
      const overCount = data.filter((b) => b.status === 'over').length;

      content.replaceChildren(
        el('div', { class: 'card-bento mb-3', style: { height: 'auto' } },
          el('div', { class: 'd-flex flex-wrap justify-content-between align-items-end gap-3 mb-3' },
            el('div', {}, el('div', { class: 'muted small fw-semibold', text: 'Total spent this month' }), el('div', { class: 'stat-value num', text: `${money(totalSpent)}` }), el('div', { class: 'muted small num', text: `of ${money(totalLimit)} budgeted` })),
            el('div', { class: 'd-flex gap-2 align-items-center' },
              overCount ? el('span', { class: 'status-pill over', text: `${overCount} over` }) : el('span', { class: `status-pill ${totalStatus}`, text: STATUS_TEXT[totalStatus] }),
              addBtn)),
          el('div', { class: 'progress budget-bar', role: 'progressbar', aria: { label: 'Total budget used', valuenow: String(Math.min(100, pct)), valuemin: '0', valuemax: '100' } },
            el('div', { class: `progress-bar ${totalStatus}`, style: { width: `${Math.min(100, pct)}%` } }))),
        el('div', { class: 'row g-3 stagger' }, data.map((b) => el('div', { class: 'col-12 col-md-6 col-lg-4' },
          el('article', { class: 'card-bento hover-lift', aria: { label: `${b.categoryName} budget` } },
            el('div', { class: 'd-flex align-items-center gap-3 mb-3' },
              el('span', { class: 'cat-emoji', vars: { '--cat': b.categoryColor }, 'aria-hidden': 'true', text: b.categoryEmoji }),
              el('div', { class: 'flex-grow-1 min-w-0' }, el('h2', { class: 'h6 mb-0 text-truncate', text: b.categoryName }), el('span', { class: `status-pill ${b.status}`, text: STATUS_TEXT[b.status] })),
              el('div', { class: 'dropdown' },
                el('button', { type: 'button', class: 'btn btn-ghost btn-icon btn-sm', 'data-bs-toggle': 'dropdown', aria: { expanded: 'false', label: `${b.categoryName} budget options` } }, icon('bi-three-dots')),
                el('ul', { class: 'dropdown-menu dropdown-menu-end p-1' },
                  el('li', {}, el('button', { type: 'button', class: 'dropdown-item', onClick: () => budgetForm({ budget: b, month }) }, icon('bi-pencil'), 'Edit limit')),
                  el('li', {}, el('a', { class: 'dropdown-item', href: `#/transactions?category=${b.categoryId}` }, icon('bi-list-ul'), 'View transactions')),
                  el('li', {}, el('button', { type: 'button', class: 'dropdown-item text-expense', onClick: async () => {
                    if (!(await confirmDialog(`Remove the ${b.categoryName} budget for this month?`, { title: 'Delete budget?' }))) return;
                    try { await api.del(`/budgets/${b.id}`); toast('Budget deleted'); load(); } catch (err) { toastError(err); }
                  } }, icon('bi-trash3'), 'Delete'))))),
            el('div', { class: 'd-flex justify-content-between align-items-baseline mb-2' },
              el('span', { class: 'fw-bold num', text: money(b.spent) }),
              el('span', { class: 'muted small num', text: `of ${money(b.limitAmount)}` })),
            el('div', { class: 'progress budget-bar', role: 'progressbar', aria: { label: `${b.categoryName} budget used`, valuenow: String(Math.min(100, b.percent)), valuemin: '0', valuemax: '100' } },
              el('div', { class: `progress-bar ${b.status}`, style: { width: `${Math.min(100, b.percent)}%` } })),
            el('div', { class: 'd-flex justify-content-between mt-2 small' },
              el('span', { class: 'muted num', text: `${b.percent}% used` }),
              el('span', { class: `num fw-semibold ${b.remaining < 0 ? 'text-expense' : 'text-income'}`, text: b.remaining < 0 ? `${money(-b.remaining)} over` : `${money(b.remaining)} left` })))))));
    } catch (err) {
      content.replaceChildren(emptyState('😵', 'Couldn’t load budgets', err.message));
    }
  }

  const offs = [store.on('budgets:changed', load), store.on('tx:changed', (e) => { if (!['delete-optimistic', 'rollback'].includes(e.action)) load(); })];
  await load();
  return () => offs.forEach((f) => f());
}
