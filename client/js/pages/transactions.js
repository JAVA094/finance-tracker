import { api } from '../api.js';
import { store } from '../state.js';
import { el, icon, txRow, skeletonList, emptyState, toastError, toast, debounce, setBusy } from '../ui.js';
import { dayLabel, money } from '../format.js';
import { openTxSheet } from '../components/txSheet.js';
import { hashQuery } from '../router.js';
import { chipScroller } from '../components/chipScroller.js';

const PAGE_SIZE = 20;

/** month: "YYYY-MM" | { from, to } (inclusive range) | undefined (everything). */
export async function downloadCsv(month, btn) {
  setBusy(btn, true, 'Exporting…');
  try {
    const range = month && typeof month === 'object' ? month : null;
    const blob = await api.blob('/reports/export.csv', range ? { from: range.from, to: range.to } : { month });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: `flowly-${range ? `${range.from}_${range.to}` : month || 'all'}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('CSV downloaded 📄');
  } catch (err) {
    toastError(err);
  } finally {
    setBusy(btn, false);
  }
}

export async function render(view) {
  const q = hashQuery();
  const filters = { q: '', type: '', categoryId: q.get('category') || '', from: '', to: '', sort: 'date_desc' };
  let page = 1;
  let totalPages = 1;
  let total = 0;
  let items = [];
  let loading = false;
  let requestSeq = 0;

  // ---- header + filters
  const exportBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: (e) => downloadCsv(undefined, e.currentTarget) }, icon('bi-download'), 'Export CSV');
  const search = el('input', { type: 'search', class: 'form-control', placeholder: 'Search notes or categories…', id: 'tx-search', 'aria-label': 'Search transactions', maxlength: '100', autocomplete: 'off' });
  const typeChips = chipScroller(el('div', { class: 'chip-scroller', role: 'group', aria: { label: 'Filter by type' } },
    [['', 'All'], ['expense', 'Expenses'], ['income', 'Income']].map(([v, label]) =>
      el('button', { type: 'button', class: 'chip', aria: { pressed: String(filters.type === v) }, dataset: { v }, onClick: (e) => {
        filters.type = v;
        typeChips.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget)));
        reload();
      } }, label))));
  const catSelect = el('select', { class: 'form-select', 'aria-label': 'Filter by category' },
    el('option', { value: '', text: 'All categories' }),
    store.get('categories').map((c) => el('option', { value: c.id, text: `${c.emoji} ${c.name} (${c.type})`, selected: String(c.id) === filters.categoryId })));
  catSelect.addEventListener('change', () => { filters.categoryId = catSelect.value; reload(); });
  const sortSelect = el('select', { class: 'form-select', 'aria-label': 'Sort' },
    [['date_desc', 'Newest first'], ['date_asc', 'Oldest first'], ['amount_desc', 'Largest amount'], ['amount_asc', 'Smallest amount']].map(([v, t]) => el('option', { value: v, text: t })));
  sortSelect.addEventListener('change', () => { filters.sort = sortSelect.value; reload(); });
  const from = el('input', { type: 'date', class: 'form-control', 'aria-label': 'From date' });
  const to = el('input', { type: 'date', class: 'form-control', 'aria-label': 'To date' });
  from.addEventListener('change', () => { filters.from = from.value; reload(); });
  to.addEventListener('change', () => { filters.to = to.value; reload(); });
  search.addEventListener('input', debounce(() => { filters.q = search.value.trim(); reload(); }, 300));

  const countLabel = el('p', { class: 'muted small mb-2', aria: { live: 'polite' } });
  const list = el('div', { class: 'tx-list' });
  const listWrap = el('div', { class: 'card-list-group' }, list);
  const sentinel = el('div', { class: 'py-2 text-center' });
  const moreBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-sm d-none', onClick: () => loadMore() }, 'Load more');
  sentinel.append(moreBtn);

  view.append(
    el('div', { class: 'page-head' }, el('h1', { text: 'Transactions' }),
      el('div', { class: 'd-flex gap-2' }, exportBtn, el('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => openTxSheet() }, icon('bi-plus-lg'), 'Add'))),
    el('div', { class: 'card-bento mb-3', style: { height: 'auto' } },
      el('div', { class: 'row g-2 align-items-center' },
        el('div', { class: 'col-12 col-lg-5' }, el('div', { class: 'input-icon' }, icon('bi-search'), search)),
        el('div', { class: 'col-12 col-lg-7' }, typeChips)),
      el('details', { class: 'mt-2' },
        el('summary', { class: 'small fw-semibold muted', style: { cursor: 'pointer', minHeight: '32px', paddingTop: '6px' } }, 'More filters'),
        el('div', { class: 'row g-2 mt-1' },
          el('div', { class: 'col-12 col-md-6 col-lg-3' }, catSelect),
          el('div', { class: 'col-6 col-lg-3' }, from),
          el('div', { class: 'col-6 col-lg-3' }, to),
          el('div', { class: 'col-12 col-md-6 col-lg-3' }, sortSelect)))),
    countLabel, listWrap, sentinel);

  function groupedRender() {
    list.replaceChildren();
    if (!items.length) {
      const filtered = filters.q || filters.type || filters.categoryId || filters.from || filters.to;
      list.append(filtered
        ? emptyState('🔍', 'No matches', 'Try a different search or clear the filters.')
        : emptyState('✍️', 'No transactions yet', 'Tap + to log your first one — it takes 5 seconds.', el('button', { class: 'btn btn-primary', onClick: () => openTxSheet() }, icon('bi-plus-lg'), 'Add transaction')));
      countLabel.textContent = '';
      return;
    }
    const byDate = filters.sort.startsWith('date');
    if (byDate) {
      const groups = new Map();
      items.forEach((t) => { if (!groups.has(t.occurredOn)) groups.set(t.occurredOn, []); groups.get(t.occurredOn).push(t); });
      for (const [day, txs] of groups) {
        const net = txs.reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0);
        list.append(el('div', { class: 'tx-day', role: 'heading', 'aria-level': '2' }, el('span', { text: dayLabel(day) }), el('span', { class: 'num', text: money(net, { sign: true }) })));
        txs.forEach((t) => list.append(txRow(t, openTxSheet)));
      }
    } else {
      items.forEach((t) => list.append(txRow(t, openTxSheet)));
    }
    countLabel.textContent = `Showing ${items.length} of ${total} transaction${total === 1 ? '' : 's'}`;
  }

  async function fetchPage(p) {
    const seq = ++requestSeq;
    const res = await api.get('/transactions', { ...filters, page: p, limit: PAGE_SIZE });
    if (seq !== requestSeq) return null; // a newer search superseded this one
    return res;
  }

  async function reload() {
    page = 1;
    loading = true;
    list.replaceChildren(skeletonList());
    try {
      const res = await fetchPage(1);
      if (!res) return;
      items = res.data;
      total = res.total;
      totalPages = res.totalPages;
      groupedRender();
    } catch (err) {
      list.replaceChildren(emptyState('😵', 'Couldn’t load transactions', err.message));
    } finally {
      loading = false;
      moreBtn.classList.toggle('d-none', page >= totalPages);
    }
  }

  async function loadMore() {
    if (loading || page >= totalPages) return;
    loading = true;
    setBusy(moreBtn, true, 'Loading…');
    try {
      const res = await fetchPage(page + 1);
      if (!res) return;
      page += 1;
      items = items.concat(res.data);
      groupedRender();
    } catch (err) {
      toastError(err);
    } finally {
      loading = false;
      setBusy(moreBtn, false);
      moreBtn.classList.toggle('d-none', page >= totalPages);
    }
  }

  // Infinite scroll (button stays as an accessible fallback)
  const io = new IntersectionObserver((entries) => { if (entries[0].isIntersecting) loadMore(); }, { rootMargin: '300px' });
  io.observe(sentinel);

  // React to the add/edit sheet — optimistic delete with rollback
  let removed = null;
  const off = store.on('tx:changed', (e) => {
    if (e.action === 'delete-optimistic') {
      const idx = items.findIndex((t) => t.id === e.id);
      if (idx < 0) return;
      removed = { idx, tx: items[idx] };
      const row = list.querySelector(`.tx-item[data-id="${e.id}"]`);
      row?.classList.add('removing');
      setTimeout(() => { items = items.filter((t) => t.id !== e.id); total -= 1; groupedRender(); }, 200);
    } else if (e.action === 'rollback' && removed) {
      items.splice(removed.idx, 0, removed.tx);
      total += 1;
      removed = null;
      groupedRender();
    } else if (e.action === 'update') {
      items = items.map((t) => (t.id === e.tx.id ? e.tx : t));
      groupedRender();
    } else if (e.action === 'create') {
      reload();
    }
  });

  await reload();
  return () => { io.disconnect(); off(); };
}
