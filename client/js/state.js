// Tiny pub/sub store shared by all pages.
const state = { user: null, categories: [] };
const subs = new Map();

export const store = {
  get: (key) => state[key],
  set(key, value) {
    state[key] = value;
    this.emit(key, value);
  },
  on(event, fn) {
    if (!subs.has(event)) subs.set(event, new Set());
    subs.get(event).add(fn);
    return () => subs.get(event).delete(fn);
  },
  emit(event, payload) {
    (subs.get(event) || []).forEach((fn) => fn(payload));
  },
};
