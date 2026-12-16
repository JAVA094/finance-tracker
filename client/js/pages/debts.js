// Debts tab: money I lent (owed to me) and money I borrowed (I owe).
// Summary cards, filter tabs, list grouped by person, add/edit sheet, detail with payments.
import { api } from '../api.js';
import { store } from '../state.js';
import { el, icon, field, openModal, confirmFromModal, toast, toastError, skeletonGrid, skeletonList, emptyState, setBusy, setFieldError, clearFieldErrors, applyFieldErrors } from '../ui.js';
import { money, todayIso, daysUntil, shortDate, fullDate, currencySymbol } from '../format.js';
import { validateAmount, validateDate } from '../validators.js';
import { hashQuery } from '../router.js';
import { chipScroller } from '../components/chipScroller.js';

const FILTERS = [
  { key: 'all', label: 'All', query: {} },
  { key: 'lent', label: 'I lent', query: { direction: 'lent', status: 'open' } },
  { key: 'borrowed', label: 'I borrowed', query: { direction: 'borrowed', status: 'open' } },
  { key: 'settled', label: 'Settled', query: { status: 'settled' } },
];

const pct = (d) => (d.amount > 0 ? Math.min(100, Math.round((d.paidAmount / d.amount) * 1000) / 10) : 0);
const directionText = (d) => (d.direction === 'lent' ? 'I lent' : 'I borrowed');

/** Due-date badge: red when overdue, amber when due within 3 days. */
function dueBadge(d) {
  if (d.status === 'settled') return el('span', { class: 'status-pill ok' }, icon('bi-check2'), ' Settled');
  if (!d.dueDate) return el('span', { class: 'badge-soft', text: 'No due date' });
  const n = daysUntil(d.dueDate);
  if (n < 0) return el('span', { class: 'status-pill over', text: `Overdue ${-n} day${n === -1 ? '' : 's'}` });
  if (n === 0) return el('span', { class: 'status-pill warning', text: 'Due today' });
  if (n <= 3) return el('span', { class: 'status-pill warning', text: `Due in ${n} day${n === 1 ? '' : 's'}` });
  return el('span', { class: 'badge-soft', text: `Due ${shortDate(d.dueDate)}` });
}

function progressBar(d) {
  const p = pct(d);
  return el('div', { class: 'progress budget-bar', role: 'progressbar', aria: { label: `${p}% repaid`, valuenow: String(p), valuemin: '0', valuemax: '100' } },
    el('div', { class: `progress-bar ${d.status === 'settled' ? 'ok' : d.direction === 'lent' ? 'debt-lent' : 'debt-borrowed'}`, style: { width: `${p}%` } }));
}

// =============================================================================
// Add / edit sheet
// =============================================================================
export function debtForm(debt, people, onDone) {
  let direction = debt?.direction || 'lent';
  const person = field({ label: 'Person', name: 'personName', value: debt?.personName || '', attrs: { maxlength: '60', required: true, autocomplete: 'off', list: 'debt-people', placeholder: 'e.g. Aziz' } });
  const datalist = el('datalist', { id: 'debt-people' }, people.map((p) => el('option', { value: p })));
  const amount = field({ label: `Amount (${currencySymbol()})`, name: 'amount', value: debt ? String(debt.amount) : '', attrs: { inputmode: 'decimal', required: true, autocomplete: 'off', placeholder: '300000' } });
  const given = field({ label: 'Date', name: 'givenOn', type: 'date', value: debt?.givenOn || todayIso() });
  const due = field({ label: 'Due date (optional)', name: 'dueDate', type: 'date', value: debt?.dueDate || '' });
  const note = field({ label: 'Note (optional)', name: 'note', value: debt?.note || '', attrs: { maxlength: '200', autocomplete: 'off', placeholder: 'What was it for?' } });
  const record = el('input', { class: 'form-check-input', type: 'checkbox', id: 'debt-record', name: 'recordInBalance', checked: debt ? debt.recordInBalance : true });
  const recordHint = el('div', { class: 'small muted', id: 'debt-record-hint', aria: { live: 'polite' } });
  const updateHint = () => {
    const a = validateAmount(amount.input.value) ? '' : ` ${money(amount.input.value.replace(',', '.'))}`;
    recordHint.textContent = record.checked
      ? direction === 'lent'
        ? `Adds an expense of${a || ' the amount'} — the money leaves your balance. It won’t count as spending in reports or budgets.`
        : `Adds income of${a || ' the amount'} — the money enters your balance. It won’t count as income in reports.`
      : 'Turn off for old debts: the debt is tracked, but your balance doesn’t change.';
  };
  const seg = el('div', { class: 'segmented type-toggle mb-3', role: 'radiogroup', aria: { label: 'Direction' } },
    [['lent', '↗ I lent'], ['borrowed', '↙ I borrowed']].map(([v, t]) =>
      el('button', { type: 'button', role: 'radio', dataset: { value: v === 'lent' ? 'expense' : 'income' }, aria: { checked: String(v === direction) }, onClick: (e) => {
        direction = v;
        seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget)));
        updateHint();
      } }, t)));
  amount.input.addEventListener('input', updateHint);
  record.addEventListener('change', updateHint);
  updateHint();

  openModal({
    title: debt ? 'Edit debt' : 'New debt',
    body: el('div', {}, seg, person.node, datalist, amount.node,
      el('div', { class: 'row g-2' }, el('div', { class: 'col-6' }, given.node), el('div', { class: 'col-6' }, due.node)),
      note.node,
      el('div', { class: 'form-check mb-1' }, record, el('label', { class: 'form-check-label fw-semibold', for: 'debt-record', text: 'Also record in my balance' })),
      recordHint),
    submitLabel: debt ? 'Save changes' : 'Add debt',
    onSubmit: async () => {
      const details = [];
      if (!person.input.value.trim()) details.push({ field: 'personName', issue: 'is required' });
      const aErr = validateAmount(amount.input.value);
      if (aErr) details.push({ field: 'amount', issue: aErr.replace(/^Amount /, '').toLowerCase() });
      const gErr = validateDate(given.input.value);
      if (gErr) details.push({ field: 'givenOn', issue: gErr.toLowerCase() });
      if (due.input.value && due.input.value < given.input.value) details.push({ field: 'dueDate', issue: 'must be on or after the date' });
      if (details.length) { const e = new Error('Please fix the highlighted fields'); e.details = details; throw e; }
      const body = {
        personName: person.input.value.trim(),
        direction,
        amount: amount.input.value.replace(',', '.'),
        givenOn: given.input.value,
        dueDate: due.input.value || null,
        note: note.input.value.trim() || null,
        recordInBalance: record.checked,
      };
      const saved = debt ? await api.put(`/debts/${debt.id}`, body) : await api.post('/debts', body);
      toast(debt ? 'Debt updated' : direction === 'lent' ? `Tracking ${money(body.amount)} lent to ${body.personName} 🤝` : `Tracking ${money(body.amount)} borrowed from ${body.personName} 🤝`);
      store.emit('tx:changed', { action: 'debt' });
      onDone?.(saved);
    },
  });
}

// =============================================================================
// Detail: summary, payment history, record payment, edit, delete
// =============================================================================
export function openDebtDetail(id, { people = [], onChange } = {}) {
  const body = el('div', {}, skeletonList(4));
  const modal = openModal({ title: 'Debt', body, footer: false });
  const titleEl = modal.root.querySelector('.modal-title');

  async function load() {
    try {
      render(await api.get(`/debts/${id}`));
    } catch (err) {
      body.replaceChildren(emptyState('😵', 'Couldn’t load this debt', err.message));
    }
  }

  function paymentForm(d) {
    const wrap = el('form', { class: 'detail-tile mb-3', novalidate: true });
    const amt = el('input', { class: 'form-control', id: 'pay-amount', name: 'amount', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', dataset: { label: 'Amount' } });
    const date = el('input', { class: 'form-control', id: 'pay-date', name: 'paidOn', type: 'date', value: todayIso(), dataset: { label: 'Date' } });
    const note = el('input', { class: 'form-control', id: 'pay-note', name: 'note', maxlength: '200', placeholder: 'Note (optional)', autocomplete: 'off', 'aria-label': 'Payment note' });
    const rec = el('input', { class: 'form-check-input', type: 'checkbox', id: 'pay-record', checked: true });
    const submit = el('button', { type: 'submit', class: 'btn btn-accent w-100 mt-2' }, icon('bi-check2'), 'Save payment');
    wrap.append(
      el('div', { class: 'row g-2' },
        el('div', { class: 'col-7' }, el('label', { class: 'form-label', for: 'pay-amount', text: `Amount (${currencySymbol()})` }), amt),
        el('div', { class: 'col-5' }, el('label', { class: 'form-label', for: 'pay-date', text: 'Date' }), date)),
      chipScroller(el('div', { class: 'chip-scroller my-2' },
        el('button', { type: 'button', class: 'chip', onClick: () => { amt.value = String(d.remaining); amt.focus(); } }, `Full remaining (${money(d.remaining)})`),
        d.remaining >= 2 ? el('button', { type: 'button', class: 'chip', onClick: () => { amt.value = String(Math.round(d.remaining * 50) / 100); amt.focus(); } }, 'Half') : null)),
      note,
      el('div', { class: 'form-check mt-2' }, rec, el('label', { class: 'form-check-label small', for: 'pay-record', text: d.direction === 'lent' ? 'Also record in my balance (adds income)' : 'Also record in my balance (adds an expense)' })),
      submit);
    wrap.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFieldErrors(wrap);
      const err = validateAmount(amt.value);
      if (err) { setFieldError(amt, err); amt.focus(); return; }
      if (Number(amt.value.replace(',', '.')) > d.remaining) { setFieldError(amt, `Max ${money(d.remaining)} — that’s all that’s left`); amt.focus(); return; }
      setBusy(submit, true);
      try {
        const updated = await api.post(`/debts/${d.id}/payments`, { amount: amt.value.replace(',', '.'), paidOn: date.value, note: note.value.trim() || null, recordInBalance: rec.checked });
        toast(updated.status === 'settled' ? `${d.personName}’s debt is fully settled 🎉` : `Payment of ${money(amt.value.replace(',', '.'))} recorded`);
        store.emit('tx:changed', { action: 'debt' });
        onChange?.();
        render(updated);
      } catch (ex) {
        if (ex.details?.length) applyFieldErrors(wrap, ex.details);
        toastError(ex);
        setBusy(submit, false);
      }
    });
    return wrap;
  }

  function render(d) {
    titleEl.textContent = `${d.personName} · ${directionText(d)}`;
    const formSlot = el('div');
    const recordBtn = el('button', { type: 'button', class: 'btn btn-accent flex-grow-1', disabled: d.status === 'settled', onClick: () => {
      recordBtn.classList.add('d-none');
      formSlot.replaceChildren(paymentForm(d));
      formSlot.querySelector('#pay-amount').focus();
    } }, icon('bi-cash-coin'), d.direction === 'lent' ? 'Record repayment' : 'Record payment');
    // replaceChildren() would print optional (null) parts as the text "null" — filter them out
    body.replaceChildren(...[
      el('div', { class: 'd-flex align-items-center gap-3 mb-3' },
        el('span', { class: `avatar ${d.direction === 'lent' ? 'avatar-lent' : 'avatar-borrowed'}`, 'aria-hidden': 'true', text: d.personName.trim()[0]?.toUpperCase() || '?' }),
        el('div', { class: 'min-w-0 flex-grow-1' },
          el('div', { class: 'small muted', text: d.direction === 'lent' ? `${d.personName} owes you` : `You owe ${d.personName}` }),
          el('div', { class: `stat-value num ${d.direction === 'lent' ? 'text-income' : 'text-expense'}`, text: money(d.remaining) })),
        dueBadge(d)),
      progressBar(d),
      el('div', { class: 'd-flex justify-content-between small muted mt-1 mb-3 num' },
        el('span', { text: `Repaid ${money(d.paidAmount)} of ${money(d.amount)}` }),
        el('span', { text: `${pct(d)}%` })),
      el('div', { class: 'row g-2 mb-3 small' },
        el('div', { class: 'col-6' }, el('div', { class: 'detail-tile' }, el('div', { class: 'label', text: 'Date' }), el('div', { class: 'fw-semibold', text: fullDate(d.givenOn) }))),
        el('div', { class: 'col-6' }, el('div', { class: 'detail-tile' }, el('div', { class: 'label', text: 'Due' }), el('div', { class: 'fw-semibold', text: d.dueDate ? fullDate(d.dueDate) : '—' })))),
      d.note ? el('p', { class: 'small mb-3' }, icon('bi-chat-left-text', 'muted'), ` ${d.note}`) : null,
      d.recordInBalance ? null : el('p', { class: 'small muted mb-3' }, icon('bi-info-circle'), ' Not recorded in your balance.'),
      el('div', { class: 'd-flex gap-2 mb-3' },
        recordBtn,
        el('button', { type: 'button', class: 'btn btn-ghost btn-icon', aria: { label: 'Edit debt' }, onClick: () => { modal.close(); debtForm(d, people, () => onChange?.()); } }, icon('bi-pencil')),
        el('button', { type: 'button', class: 'btn btn-danger-soft btn-icon', aria: { label: 'Delete debt' }, onClick: async () => {
          const linked = d.recordInBalance || d.payments.some((p) => p.inBalance);
          if (!(await confirmFromModal(modal, `Delete this debt with ${d.personName}?${linked ? ' Its balance entries (and all payments) will be removed too.' : ''}`, { title: 'Delete debt?' }))) {
            openDebtDetail(d.id, { people, onChange });
            return;
          }
          try {
            await api.del(`/debts/${d.id}`);
            toast('Debt deleted');
            store.emit('tx:changed', { action: 'debt' });
            modal.close();
            onChange?.();
          } catch (err) { toastError(err); }
        } }, icon('bi-trash3'))),
      formSlot,
      el('h3', { class: 'h6 mb-2', text: `Payment history${d.payments.length ? ` (${d.payments.length})` : ''}` }),
      d.payments.length
        ? el('div', { class: 'd-flex flex-column gap-1' }, d.payments.map((p) =>
          el('div', { class: 'd-flex align-items-center gap-3 p-2 rounded-3', style: { background: 'var(--surface-2)' } },
            el('span', { class: 'tx-emoji', vars: { '--cat': d.direction === 'lent' ? '#3DFFA2' : '#FF5C7A' }, 'aria-hidden': 'true', text: '💸' }),
            el('div', { class: 'flex-grow-1 min-w-0' },
              el('div', { class: 'fw-semibold num', text: money(p.amount) }),
              el('div', { class: 'small muted text-truncate', text: `${fullDate(p.paidOn)}${p.note ? ` · ${p.note}` : ''}${p.inBalance ? '' : ' · not in balance'}` })),
            el('button', { type: 'button', class: 'btn btn-ghost btn-icon btn-sm', aria: { label: `Delete payment of ${money(p.amount)}` }, onClick: async () => {
              const ok = await confirmFromModal(modal, `Remove the ${money(p.amount)} payment?${p.inBalance ? ' Its balance entry is removed too.' : ''}`, { title: 'Delete payment?' });
              if (ok) {
                try {
                  await api.del(`/debts/${d.id}/payments/${p.id}`);
                  toast('Payment removed');
                  store.emit('tx:changed', { action: 'debt' });
                  onChange?.();
                } catch (err) { toastError(err); }
              }
              openDebtDetail(d.id, { people, onChange });
            } }, icon('bi-x-lg')))))
        : el('p', { class: 'small muted mb-0', text: 'No payments yet.' }),
    ].filter(Boolean));
  }

  load();
  return modal;
}

// =============================================================================
// Page
// =============================================================================
export async function render(view, ctx = { isCurrent: () => true }) {
  let filter = 'all';
  let seq = 0;
  let people = [];
  const summaryRow = el('div', { class: 'row g-3 mb-3' });
  const list = el('div');
  const tabs = el('div', { class: 'segmented mb-3', role: 'tablist', aria: { label: 'Filter debts' }, style: { maxWidth: '520px' } },
    FILTERS.map((f) => el('button', { type: 'button', role: 'tab', dataset: { key: f.key }, aria: { selected: String(f.key === filter), checked: String(f.key === filter) }, onClick: () => {
      filter = f.key;
      tabs.querySelectorAll('button').forEach((b) => {
        const on = b.dataset.key === filter;
        b.setAttribute('aria-selected', String(on));
        b.setAttribute('aria-checked', String(on));
      });
      loadList();
    } }, f.label)));

  view.append(
    el('div', { class: 'page-head' },
      el('div', {}, el('h1', { text: 'Debts' }), el('p', { class: 'muted mb-0 small', text: 'Money you lent and borrowed — tracked until it’s paid back.' })),
      el('button', { type: 'button', class: 'btn btn-primary', onClick: () => debtForm(null, people, reload) }, icon('bi-plus-lg'), 'New debt')),
    summaryRow, tabs, list);

  const statCard = (label, value, cls, hint, iconName, col = 'col-6 col-md-4') =>
    el('div', { class: col }, el('section', { class: 'card-bento' },
      el('h2', { class: 'card-title-sm mb-2' }, icon(iconName), label),
      el('div', { class: `stat-value goal-amount num ${cls}`, text: value }),
      el('div', { class: 'muted small mt-1', text: hint })));

  async function loadSummary() {
    summaryRow.replaceChildren(...skeletonGrid([['col-6 col-md-4', 112], ['col-6 col-md-4', 112], ['col-12 col-md-4', 112]]).children);
    try {
      const s = await api.get('/debts/summary');
      if (!ctx.isCurrent()) return;
      summaryRow.replaceChildren(
        statCard('I owe', money(s.iOwe), s.iOwe > 0 ? 'text-expense' : '', 'still to pay back', 'bi-arrow-up-right-circle'),
        statCard('Owed to me', money(s.owedToMe), s.owedToMe > 0 ? 'text-income' : '', s.overdueCount ? `${s.overdueCount} overdue` : 'waiting to come back', 'bi-arrow-down-left-circle'),
        statCard('Net balance', money(s.net, { sign: s.net !== 0 }), s.net > 0 ? 'text-income' : s.net < 0 ? 'text-expense' : '', s.net >= 0 ? 'in your favour' : 'you owe more than you’re owed', 'bi-calculator', 'col-12 col-md-4'));
    } catch (err) {
      summaryRow.replaceChildren(el('div', { class: 'col-12' }, emptyState('😵', 'Couldn’t load totals', err.message)));
    }
  }

  async function loadList() {
    const my = ++seq;
    list.replaceChildren(el('div', { class: 'card-list-group' }, skeletonList(4)));
    let data;
    try {
      ({ data } = await api.get('/debts', FILTERS.find((f) => f.key === filter).query));
    } catch (err) {
      if (my === seq) list.replaceChildren(emptyState('😵', 'Couldn’t load debts', err.message, el('button', { type: 'button', class: 'btn btn-primary', onClick: loadList }, 'Retry')));
      return;
    }
    if (my !== seq || !ctx.isCurrent()) return;
    if (filter === 'all') people = [...new Set(data.map((d) => d.personName))];
    if (!data.length) {
      const msg = {
        all: ['🤝', 'No debts yet', 'Lent a friend money or borrowed some? Track it here until it’s paid back.'],
        lent: ['🙌', 'Nobody owes you', 'Money you lend will show up here.'],
        borrowed: ['😌', 'You don’t owe anyone', 'Money you borrow will show up here.'],
        settled: ['📭', 'Nothing settled yet', 'Fully repaid debts move here.'],
      }[filter];
      list.replaceChildren(el('div', { class: 'card-bento' }, emptyState(...msg, filter === 'all' ? el('button', { type: 'button', class: 'btn btn-primary', onClick: () => debtForm(null, people, reload) }, icon('bi-plus-lg'), 'Add a debt') : null)));
      return;
    }
    // Group by person (case-insensitive)
    const groups = new Map();
    data.forEach((d) => {
      const k = d.personName.trim().toLowerCase();
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(d);
    });
    list.replaceChildren(el('div', { class: 'd-flex flex-column gap-3 stagger' }, [...groups.values()].map((debts) => {
      const name = debts[0].personName;
      const net = debts.filter((d) => d.status === 'open').reduce((s, d) => s + (d.direction === 'lent' ? d.remaining : -d.remaining), 0);
      return el('section', { class: 'card-bento', aria: { label: `Debts with ${name}` } },
        el('div', { class: 'd-flex align-items-center gap-3 mb-2' },
          el('span', { class: 'avatar', 'aria-hidden': 'true', text: name.trim()[0]?.toUpperCase() || '?' }),
          el('h2', { class: 'h5 mb-0 flex-grow-1 text-truncate', text: name }),
          el('span', { class: `small fw-semibold num ${net > 0 ? 'text-income' : net < 0 ? 'text-expense' : 'muted'}`, text: net > 0 ? `owes you ${money(net)}` : net < 0 ? `you owe ${money(-net)}` : 'all settled' })),
        el('div', { class: 'd-flex flex-column gap-2' }, debts.map((d) =>
          el('button', { type: 'button', class: 'debt-item', onClick: () => openDebtDetail(d.id, { people, onChange: reload }), aria: { label: `${directionText(d)} ${money(d.amount)}, ${money(d.remaining)} remaining. Open details` } },
            el('div', { class: 'd-flex align-items-center gap-2 flex-wrap mb-2' },
              el('span', { class: `dir-pill ${d.direction}` }, icon(d.direction === 'lent' ? 'bi-arrow-up-right' : 'bi-arrow-down-left'), d.direction === 'lent' ? 'Lent' : 'Borrowed'),
              el('span', { class: 'fw-bold num', text: money(d.amount) }),
              el('span', { class: 'ms-auto' }, dueBadge(d))),
            progressBar(d),
            el('div', { class: 'd-flex justify-content-between small mt-1 num' },
              el('span', { class: 'muted', text: `Paid ${money(d.paidAmount)}` }),
              el('span', { class: d.status === 'settled' ? 'text-income fw-semibold' : 'fw-semibold', text: d.status === 'settled' ? 'Fully repaid' : `${money(d.remaining)} left` })),
            d.note ? el('div', { class: 'small muted text-truncate mt-1', text: d.note }) : null))));
    })));
  }

  function reload() {
    loadSummary();
    loadList();
  }

  await Promise.all([loadSummary(), loadList()]);
  const openId = Number(hashQuery().get('open'));
  if (openId && ctx.isCurrent()) openDebtDetail(openId, { people, onChange: reload });
  return store.on('tx:changed', (e) => { if (e.action !== 'debt') reload(); });
}
