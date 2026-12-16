// Client-side validation mirrors the server's Zod rules (the server never trusts these).
import { addDaysIso, todayIso } from './format.js';

export function validateAmount(raw) {
  const s = String(raw ?? '').trim().replace(',', '.');
  if (!s) return 'Enter an amount';
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return 'Use numbers with at most 2 decimals';
  if (Number(s) <= 0) return 'Amount must be greater than 0';
  if (Number(s) > 9999999999.99) return 'That amount is too large';
  return null;
}

export function validateDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return 'Pick a valid date';
  if (iso > addDaysIso(todayIso(), 366)) return 'Date can’t be more than a year ahead';
  if (iso < '1970-01-01') return 'Date is too far in the past';
  return null;
}

export function validateEmail(v) {
  const s = String(v || '').trim();
  if (!s) return 'Email is required';
  if (s.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return 'Enter a valid email address';
  return null;
}

export function validatePassword(v) {
  if (!v) return 'Password is required';
  if (v.length < 8) return 'At least 8 characters';
  if (v.length > 72) return 'At most 72 characters';
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return 'Use at least one letter and one number';
  return null;
}

const COMMON = ['password', '12345678', 'qwerty', 'iloveyou', 'admin', 'welcome', 'flowly', 'letmein', '11111111', 'abc123'];

/** 0–4 strength score with a label (length matters most — NIST SP 800-63B). */
export function passwordStrength(pw) {
  if (!pw) return { score: 0, label: '' };
  const lower = pw.toLowerCase();
  if (COMMON.some((c) => lower.includes(c))) return { score: 1, label: 'Too common' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (classes >= 3) score++;
  if (pw.length >= 16 || (classes === 4 && pw.length >= 10)) score++;
  score = Math.max(1, Math.min(4, score));
  return { score, label: ['', 'Weak', 'Fair', 'Good', 'Strong'][score] };
}
