// Savings goals: cards with progress, "+ Add money" and "Withdraw" on EVERY goal (also completed
// ones), contribution sheet, goal detail with history, deep link #/goals?goal=ID.
import { api } from '../api.js';
import { store } from '../state.js';
import { el, icon, field, openModal, confirmDialog, confirmFromModal, toast, toastError, ring, skeletonGrid, skeletonList, emptyState, prefersReducedMotion, setFieldError } from '../ui.js';
import { money, daysUntil, shortDate, fullDate, currencySymbol, currencyCode, compact, todayIso } from '../format.js';
import { validateAmount, validateDate } from '../validators.js';
import { hashQuery } from '../router.js';
import { chipScroller } from '../components/chipScroller.js';

function celebrate() {
  if (prefersReducedMotion() || !window.confetti) return;
  // Own canvas + no worker: works under our strict CSP (no blob: workers).
  const canvas = el('canvas', { class: 'confetti-canvas', 'aria-hidden': 'true' });
  document.body.append(canvas);
  const fire = window.confetti.create(canvas, { resize: true, useWorker: false });
  const colors = ['#7C5CFF', '#FF5CAD', '#C6FF3D', '#3DFFA2', '#FFB020'];
  fire({ particleCount: 140, spread: 80, origin: { y: 0.7 }, colors });
  setTimeout(() => fire({ particleCount: 80, angle: 60, spread: 60, origin: { x: 0 }, colors }), 250);
  setTimeout(() => fire({ particleCount: 80, angle: 120, spread: 60, origin: { x: 1 }, colors }), 400);
  setTimeout(() => canvas.remove(), 4000);
}

/** Tell the rest of the app (Home "Savings goals" card, transaction list) that goals changed. */
function notifyChanged({ balance = false } = {}) {
  store.emit('goals:changed');
  if (balance) store.emit('tx:changed', { action: 'goal' });
}

const toAmount = (raw) => String(raw ?? '').trim().replace(',', '.');

function goalForm(goal, onDone) {
  const title = field({ label: 'What are you saving for?', name: 'title', value: goal?.title || '', attrs: { maxlength: '80', required: true, placeholder: 'e.g. New laptop 💻', autocomplete: 'off' } });
  const target = field({ label: `Target amount (${currencySymbol()})`, name: 'targetAmount', value: goal ? String(goal.targetAmount) : '', attrs: { inputmode: 'decimal', required: true, autocomplete: 'off' } });
  const deadline = field({ label: 'Deadline (optional)', name: 'deadline', type: 'date', value: goal?.deadline || '' });
  openModal({
    title: goal ? 'Edit goal' : 'New savings goal',
    body: el('div', {}, title.node, target.node, deadline.node),
    submitLabel: goal ? 'Save' : 'Create goal',
    onSubmit: async () => {
      const details = [];
      if (!title.input.value.trim()) details.push({ field: 'title', issue: 'is required' });
      const amountErr = validateAmount(target.input.value);
      if (amountErr) details.push({ field: 'targetAmount', issue: amountErr.replace(/^Amount /, '').toLowerCase() });
      if (deadline.input.value && validateDate(deadline.input.value)) details.push({ field: 'deadline', issue: 'is not a valid date' });
      if (details.length) { const e = new Error('Please fix the highlighted fields'); e.details = details; throw e; }
      const body = { title: title.input.value.trim(), targetAmount: toAmount(target.input.value), deadline: deadline.input.value || null };
      if (goal) await api.put(`/goals/${goal.id}`, body);
      else await api.post('/goals', body);
      toast(goal ? 'Goal updated' : 'Goal created 🌟');
      notifyChanged();
      onDone();
    },
  });
}

// =============================================================================
// Add money / Withdraw sheet
// =============================================================================
export function openContribution(goal, type, onDone) {
  const isDeposit = type === 'deposit';
  const available = goal.savedAmount;
  const amount = el('input', { id: 'gc-amount', name: 'amount', class: 'amount-display', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', maxlength: '13', dataset: { label: 'Amount' }, aria: { describedby: 'gc-amount-hint' } });
  const hint = el('div', { class: 'amount-currency num', id: 'gc-amount-hint', aria: { live: 'polite' } });
  const date = field({ label: 'Date', name: 'occurredOn', type: 'date', value: todayIso() });
  const note = field({ label: 'Note (optional)', name: 'note', attrs: { maxlength: '200', autocomplete: 'off', placeholder: isDeposit ? 'e.g. Part of my stipend' : 'e.g. Needed it for rent' } });
  const record = el('input', { class: 'form-check-input', type: 'checkbox', id: 'gc-record', name: 'recordInBalance' }); // OFF by default
  const recordHint = el('div', { class: 'small muted' });
  const updateRecordHint = () => {
    recordHint.textContent = record.checked
      ? isDeposit
        ? 'Moves the money out of your balance (shown with a “Savings” badge). It never counts as spending.'
        : 'Moves the money back into your balance (shown with a “Savings” badge). It never counts as income.'
      : 'Off: only the goal changes — your balance stays the same.';
  };
  record.addEventListener('change', updateRecordHint);
  updateRecordHint();

  const validate = () => {
    const raw = toAmount(amount.value);
    if (!raw) { hint.textContent = currencyCode(); setFieldError(amount, ''); return 'empty'; }
    const err = validateAmount(raw);
    if (err) { setFieldError(amount, err); return err; }
    if (!isDeposit && Number(raw) > available) {
      setFieldError(amount, `You can withdraw at most ${money(available)}`);
      return 'over';
    }
    setFieldError(amount, '');
    hint.textContent = isDeposit
      ? `${money(raw)}${goal.savedAmount + Number(raw) >= goal.targetAmount && !goal.reached ? ' · reaches your goal 🎉' : ''}`
      : `${money(raw)} of ${money(available)} available`;
    return null;
  };
  amount.addEventListener('input', () => {
    amount.value = amount.value.replace(',', '.').replace(/[^\d.]/g, '');
    validate();
  });

  const setAmount = (v) => { amount.value = String(Math.round(v * 100) / 100); validate(); amount.focus(); };
  const remaining = Math.max(0, goal.targetAmount - goal.savedAmount);
  const steps = [50000, 100000, 500000];
  const chips = chipScroller(el('div', { class: 'chip-scroller mb-3', role: 'group', aria: { label: 'Quick amounts' } },
    steps.filter((v) => isDeposit || v <= available).map((v) =>
      el('button', { type: 'button', class: 'chip', onClick: () => setAmount(Math.min(isDeposit ? Infinity : available, (Number(toAmount(amount.value)) || 0) + v)) }, `+${new Intl.NumberFormat('ru-RU').format(v)}`)),
    isDeposit && remaining > 0 ? el('button', { type: 'button', class: 'chip', onClick: () => setAmount(remaining) }, `Finish it (${compact(remaining)})`) : null,
    !isDeposit && available > 0 ? el('button', { type: 'button', class: 'chip', onClick: () => setAmount(available) }, `All (${compact(available)})`) : null));

  const modal = openModal({
    title: isDeposit ? `Add money · ${goal.title}` : `Withdraw · ${goal.title}`,
    body: el('div', {},
      el('div', { class: 'amount-wrap' }, el('label', { for: 'gc-amount', class: 'visually-hidden', text: 'Amount' }), amount),
      hint,
      el('p', { class: `text-center small mb-3 ${isDeposit ? 'muted' : 'fw-semibold'}`, text: isDeposit ? `Saved ${money(goal.savedAmount)} of ${money(goal.targetAmount)}` : `Available to withdraw: ${money(available)}` }),
      chips,
      el('div', { class: 'row g-2' }, el('div', { class: 'col-12 col-sm-5' }, date.node), el('div', { class: 'col-12 col-sm-7' }, note.node)),
      el('div', { class: 'form-check mb-1' }, record, el('label', { class: 'form-check-label fw-semibold', for: 'gc-record', text: 'Also record in my balance' })),
      recordHint),
    submitLabel: isDeposit ? 'Add money' : 'Withdraw',
    submitClass: isDeposit ? 'btn-accent' : 'btn-danger-soft',
    onSubmit: async () => {
      const problem = validate();
      if (problem) {
        if (problem === 'empty') setFieldError(amount, 'Enter an amount');
        amount.focus();
        const e = new Error(problem === 'over' ? `You can withdraw at most ${money(available)}` : 'Please enter a valid amount');
        throw e;
      }
      const dErr = validateDate(date.input.value);
      if (dErr) { const e = new Error(dErr); e.details = [{ field: 'occurredOn', issue: dErr.toLowerCase() }]; throw e; }
      const value = toAmount(amount.value);
      const res = await api.post(`/goals/${goal.id}/contributions`, {
        type, amount: value, occurredOn: date.input.value, note: note.input.value.trim() || null, recordInBalance: record.checked,
      });
      if (res.justReached) {
        toast(`Goal reached! “${goal.title}” is fully funded 🎉`, 'success', { duration: 5000 });
        celebrate();
      } else if (res.reopened) {
        toast(`“${goal.title}” is active again — ${money(res.remaining)} to go`, 'info', { duration: 4500 });
      } else {
        toast(isDeposit ? `+${money(value)} saved 💪` : `${money(value)} withdrawn`);
      }
      notifyChanged({ balance: record.checked });
      onDone?.(res);
    },
  });
  // Large input gets focus on desktop; mobile users tap it (avoids the keyboard covering the sheet)
  modal.root.addEventListener('shown.bs.modal', () => { if (window.matchMedia('(min-width: 768px)').matches) amount.focus(); });
  validate();
  return modal;
}

// =============================================================================
// Goal detail: progress + contribution history
// =============================================================================
export function openGoalDetail(goalId, { onChange } = {}) {
  const body = el('div', {}, skeletonList(4));
  const modal = openModal({ title: 'Goal', body, footer: false });
  const titleEl = modal.root.querySelector('.modal-title');
  const reopen = () => openGoalDetail(goalId, { onChange });
  void onChange;

  async function load() {
    let goal;
    let history;
    try {
      [goal, { data: history }] = await Promise.all([api.get(`/goals/${goalId}`), api.get(`/goals/${goalId}/contributions`)]);
    } catch (err) {
      body.replaceChildren(emptyState('😵', 'Couldn’t load this goal', err.message));
      return;
    }
    if (!modal.root.isConnected) return;
    titleEl.textContent = goal.title;
    const openSheet = (type) => {
      modal.close();
      openContribution(goal, type, () => { onChange?.(); reopen(); });
    };
    body.replaceChildren(...[
      el('div', { class: 'd-flex align-items-center gap-3 mb-3' },
        ring(goal.percent, { size: 104, stroke: 11, color: goal.reached ? 'var(--income)' : null, gradient: !goal.reached, label: goal.reached ? '🎉' : undefined, sub: goal.reached ? 'reached' : 'saved' }),
        el('div', { class: 'min-w-0' },
          el('div', { class: 'stat-value goal-amount num', text: money(goal.savedAmount) }),
          el('div', { class: 'small muted num', text: `of ${money(goal.targetAmount)}` }),
          goal.reached
            ? el('div', { class: 'd-flex gap-2 flex-wrap mt-2' }, el('span', { class: 'status-pill ok' }, icon('bi-trophy'), ' Goal reached'), goal.overTarget > 0 ? el('span', { class: 'badge-soft num', text: `+${money(goal.overTarget)} extra` }) : null)
            : el('div', { class: 'small mt-2 num', text: `${money(goal.remaining)} to go` }),
          goal.deadline ? el('div', { class: 'small muted mt-1' }, icon('bi-calendar-event'), ` ${fullDate(goal.deadline)}`) : null)),
      el('div', { class: 'd-flex gap-2 mb-4' },
        el('button', { type: 'button', class: 'btn btn-accent flex-grow-1', onClick: () => openSheet('deposit') }, icon('bi-plus-lg'), 'Add money'),
        el('button', { type: 'button', class: 'btn btn-ghost flex-grow-1', disabled: goal.savedAmount <= 0, title: goal.savedAmount <= 0 ? 'Nothing saved yet' : undefined, onClick: () => openSheet('withdraw') }, icon('bi-box-arrow-up'), 'Withdraw')),
      el('h3', { class: 'h6 mb-2', text: `History${history.length ? ` (${history.length})` : ''}` }),
      history.length
        ? el('div', { class: 'd-flex flex-column gap-1' }, history.map((c) => {
          const dep = c.type === 'deposit';
          return el('div', { class: 'd-flex align-items-center gap-3 p-2 rounded-3', style: { background: 'var(--surface-2)' } },
            el('span', { class: `contrib-icon ${dep ? 'dep' : 'wd'}`, 'aria-hidden': 'true' }, icon(dep ? 'bi-arrow-down-left' : 'bi-arrow-up-right')),
            el('div', { class: 'flex-grow-1 min-w-0' },
              el('div', { class: `fw-bold num ${dep ? 'text-income' : 'text-expense'}`, text: `${dep ? '+' : '−'}${money(c.amount)}` }),
              el('div', { class: 'small muted text-truncate', text: `${dep ? 'Deposit' : 'Withdrawal'} · ${fullDate(c.occurredOn)}${c.note ? ` · ${c.note}` : ''}` })),
            c.inBalance ? el('span', { class: 'badge-savings', title: 'Also recorded in your balance', text: 'In balance' }) : null,
            el('button', { type: 'button', class: 'btn btn-ghost btn-icon btn-sm', aria: { label: `Delete ${dep ? 'deposit' : 'withdrawal'} of ${money(c.amount)}` }, onClick: async () => {
              if (!(await confirmFromModal(modal, `Delete this ${dep ? 'deposit' : 'withdrawal'} of ${money(c.amount)}?${c.inBalance ? ' Its balance entry is removed too.' : ''}`, { title: 'Delete entry?' }))) {
                reopen();
                return;
              }
              try {
                const res = await api.del(`/goals/${goalId}/contributions/${c.id}`);
                toast(res.reopened ? `Entry deleted — “${goal.title}” is active again` : 'Entry deleted');
                notifyChanged({ balance: c.inBalance });
                onChange?.();
              } catch (err) {
                toastError(err);
              }
              reopen();
            } }, icon('bi-trash3')));
        }))
        : el('p', { class: 'small muted mb-0', text: 'No deposits or withdrawals yet.' }),
    ].filter(Boolean));
  }
  load();
  return modal;
}

// =============================================================================
// Goal card
// =============================================================================
function goalCard(g, reload) {
  const dl = g.deadline ? daysUntil(g.deadline) : null;
  const deadlineText = g.deadline == null ? 'No deadline' : g.reached ? `Done · was due ${shortDate(g.deadline)}` : dl < 0 ? `Overdue by ${-dl} days` : dl === 0 ? 'Due today' : `${dl} days left · ${shortDate(g.deadline)}`;
  const perMonth = !g.reached && dl > 0 ? (g.targetAmount - g.savedAmount) / Math.max(1, dl / 30) : null;
  const detail = () => openGoalDetail(g.id, { onChange: reload });
  return el('div', { class: 'col-12 col-md-6 col-lg-4' },
    el('article', {
      class: 'card-bento card-clickable d-flex flex-column',
      tabindex: '-1',
      dataset: { goalId: g.id },
      aria: { label: `Goal: ${g.title}` },
      // click on any non-interactive part of the card opens the detail (buttons keep their own action)
      onClick: (e) => { if (!e.target.closest('a, button, .dropdown-menu')) detail(); },
    },
    el('div', { class: 'd-flex justify-content-between align-items-start gap-2' },
      el('h2', { class: 'h5 mb-0', text: g.title }),
      el('div', { class: 'dropdown' },
        el('button', { type: 'button', class: 'btn btn-ghost btn-icon btn-sm', 'data-bs-toggle': 'dropdown', aria: { expanded: 'false', label: `${g.title} options` } }, icon('bi-three-dots')),
        el('ul', { class: 'dropdown-menu dropdown-menu-end p-1' },
          el('li', {}, el('button', { type: 'button', class: 'dropdown-item', onClick: detail }, icon('bi-clock-history'), 'History')),
          el('li', {}, el('button', { type: 'button', class: 'dropdown-item', onClick: () => goalForm(g, reload) }, icon('bi-pencil'), 'Edit')),
          el('li', {}, el('button', { type: 'button', class: 'dropdown-item text-expense', onClick: async () => {
            if (!(await confirmDialog(`Delete “${g.title}”? Its history (and any balance entries) will be removed.`, { title: 'Delete goal?' }))) return;
            try { await api.del(`/goals/${g.id}`); toast('Goal deleted'); notifyChanged({ balance: true }); reload(); } catch (err) { toastError(err); }
          } }, icon('bi-trash3'), 'Delete'))))),
    el('div', { class: 'd-flex align-items-center gap-3 my-3' },
      ring(g.percent, { size: 100, stroke: 11, color: g.reached ? 'var(--income)' : null, gradient: !g.reached, label: g.reached ? '🎉' : undefined, sub: g.reached ? 'reached' : 'saved' }),
      el('div', { class: 'min-w-0' },
        el('div', { class: 'stat-value goal-amount num', text: money(g.savedAmount) }),
        el('div', { class: 'muted small num', text: `of ${money(g.targetAmount)}` }),
        g.reached
          ? el('div', { class: 'd-flex gap-1 flex-wrap mt-2' }, el('span', { class: 'status-pill ok' }, icon('bi-trophy'), ' Goal reached'), g.overTarget > 0 ? el('span', { class: 'badge-soft num', text: `+${compact(g.overTarget)} extra` }) : null)
          : el('div', { class: 'small fw-semibold mt-2 num', text: `${money(g.remaining)} to go` }),
        el('div', { class: `small mt-1 ${dl !== null && dl < 0 && !g.reached ? 'text-expense' : 'muted'}` }, icon('bi-calendar-event'), ` ${deadlineText}`),
        perMonth ? el('div', { class: 'small muted mt-1 num', text: `≈ ${money(Math.ceil(perMonth))}/month to finish` }) : null)),
    el('div', { class: 'progress goal-bar mb-3', 'aria-hidden': 'true' },
      el('div', { class: 'progress-bar', style: { width: `${Math.min(100, g.percent)}%`, background: g.reached ? 'var(--income)' : 'var(--gradient)' } })),
    el('div', { class: 'mt-auto d-flex gap-2 goal-actions' },
      // the page reloads itself on 'goals:changed', so no extra callback here
      el('button', { type: 'button', class: 'btn btn-accent flex-grow-1', onClick: () => openContribution(g, 'deposit') }, icon('bi-plus-lg'), 'Add money'),
      el('button', { type: 'button', class: 'btn btn-ghost flex-grow-1', disabled: g.savedAmount <= 0, title: g.savedAmount <= 0 ? 'Nothing saved yet' : undefined, onClick: () => openContribution(g, 'withdraw') }, icon('bi-box-arrow-up'), 'Withdraw'))));
}

/** Scrolls to a goal card, highlights it and moves focus there (opened from the dashboard). */
function focusGoal(id) {
  const card = document.querySelector(`[data-goal-id="${Number(id)}"]`);
  if (!card) {
    toast('That goal doesn’t exist any more', 'info');
    return null;
  }
  card.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
  card.classList.remove('goal-highlight');
  void card.offsetWidth; // restart the animation
  card.classList.add('goal-highlight');
  card.focus({ preventScroll: true });
  return card;
}

export async function render(view, ctx = { isCurrent: () => true }) {
  const content = el('div');
  view.append(
    el('div', { class: 'page-head' }, el('h1', { text: 'Savings goals' }),
      el('button', { type: 'button', class: 'btn btn-primary', onClick: () => goalForm(null, load) }, icon('bi-plus-lg'), 'New goal')),
    content);

  let seq = 0;
  async function load() {
    const my = ++seq;
    content.replaceChildren(skeletonGrid([['col-12 col-md-6 col-lg-4', 320], ['col-12 col-md-6 col-lg-4', 320], ['col-12 col-md-6 col-lg-4', 320]]));
    try {
      // Fresh data on every visit — nothing is cached between navigations
      const { data } = await api.get('/goals');
      if (my !== seq || !ctx.isCurrent()) return;
      if (!data.length) {
        content.replaceChildren(el('div', { class: 'card-bento' }, emptyState('🌟', 'No goals yet', 'Saving is easier with a target. Start with something small and fun.', el('button', { class: 'btn btn-primary', onClick: () => goalForm(null, load) }, icon('bi-plus-lg'), 'Create a goal'))));
        return;
      }
      const saved = data.reduce((s, g) => s + g.savedAmount, 0);
      const target = data.reduce((s, g) => s + g.targetAmount, 0);
      const reached = data.filter((g) => g.reached).length;
      content.replaceChildren(
        el('p', { class: 'muted mb-3 num', text: `${money(saved)} saved across ${data.length} goal${data.length > 1 ? 's' : ''} · ${Math.min(100, Math.round((saved / target) * 100))}% of ${money(target)}${reached ? ` · ${reached} reached 🏆` : ''}` }),
        el('div', { class: 'row g-3 stagger' }, data.map((g) => goalCard(g, load))));
    } catch (err) {
      if (my === seq) content.replaceChildren(emptyState('😵', 'Couldn’t load goals', err.message, el('button', { class: 'btn btn-primary', onClick: load }, 'Retry')));
    }
  }
  await load();
  const target = hashQuery().get('goal');
  if (target && ctx.isCurrent() && focusGoal(target)) openGoalDetail(Number(target), { onChange: load });
  return store.on('goals:changed', () => { if (ctx.isCurrent()) load(); });
}
