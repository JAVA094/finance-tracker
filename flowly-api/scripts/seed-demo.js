'use strict';
/**
 * Creates (or resets) the public demo account with ~6 months of realistic data.
 * Safe to run repeatedly: the demo user is deleted and rebuilt each time.
 * Usage: npm run seed:demo
 */
const bcrypt = require('bcrypt');
const env = require('../src/config/env');
const { pool, withTransaction } = require('../src/db/pool');
const users = require('../src/repositories/userRepository');
const categories = require('../src/repositories/categoryRepository');
const { syncDue } = require('../src/services/recurringService');
const { toIsoDate, addDays, shiftMonth } = require('../src/utils/dates');

const EMAIL = (process.env.DEMO_EMAIL || 'demo@flowly.app').toLowerCase();
const PASSWORD = process.env.DEMO_PASSWORD || 'Demo1234!';

// Deterministic PRNG so the demo looks the same every reset (mulberry32).
let seed = 20261215;
function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (min, max, step = 1000) => Math.round((min + rand() * (max - min)) / step) * step;
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;

const NOTES = {
  Food: ['Lunch with friends', 'Plov at the centre', 'Groceries', 'Samsa & tea', 'Burger night', 'Korzinka run'],
  Transport: ['Metro', 'Yandex Go', 'Bus card top-up', 'Taxi home'],
  Coffee: ['Latte', 'Flat white', 'Iced americano', 'Coffee before class'],
  Shopping: ['Sneakers', 'Hoodie', 'Phone case', 'Uzum order', 'Books'],
  Fun: ['Cinema', 'Steam sale', 'Bowling', 'Concert ticket', 'Karaoke'],
  Health: ['Pharmacy', 'Vitamins'],
  Education: ['Online course', 'Printing', 'Notebook & pens'],
};

async function main() {
  if (process.argv.includes('--if-missing')) {
    const { rows } = await pool.query('SELECT 1 FROM users WHERE email = $1', [EMAIL]);
    if (rows.length) {
      console.log(`[seed] demo user ${EMAIL} already exists (run "npm run seed:demo" to reset it)`);
      return;
    }
  }
  const today = toIsoDate(new Date());
  const passwordHash = await bcrypt.hash(PASSWORD, env.BCRYPT_COST);

  await withTransaction(async (client) => {
    await client.query('DELETE FROM users WHERE email = $1', [EMAIL]);
    const user = await users.create(client, { email: EMAIL, displayName: 'Demo Student', passwordHash });
    await categories.insertDefaults(client, user.id);
    const { rows: cats } = await client.query('SELECT id, name, type FROM categories WHERE user_id = $1', [user.id]);
    const cat = Object.fromEntries(cats.map((c) => [`${c.type}:${c.name}`, c.id]));

    const txs = [];
    const add = (type, name, amount, date, method, note) =>
      txs.push([user.id, cat[`${type}:${name}`], amount, type, method, note || null, date]);

    // ~180 days of everyday spending; leave a "current streak" of the last 6 days.
    for (let i = 180; i >= 0; i--) {
      const d = addDays(today, -i);
      const skipDay = i > 6 && chance(0.18);
      if (skipDay) continue;
      if (chance(0.85)) add('expense', 'Food', between(25000, 95000), d, pick(['card', 'cash', 'wallet']), pick(NOTES.Food));
      if (chance(0.6)) add('expense', 'Transport', between(3000, 28000), d, pick(['card', 'wallet']), pick(NOTES.Transport));
      if (chance(0.45)) add('expense', 'Coffee', between(15000, 38000), d, 'card', pick(NOTES.Coffee));
      if (chance(0.12)) add('expense', 'Shopping', between(90000, 650000), d, 'card', pick(NOTES.Shopping));
      if (chance(0.14)) add('expense', 'Fun', between(40000, 260000), d, pick(['card', 'cash']), pick(NOTES.Fun));
      if (chance(0.04)) add('expense', 'Health', between(30000, 180000), d, 'cash', pick(NOTES.Health));
      if (chance(0.05)) add('expense', 'Education', between(20000, 300000), d, 'card', pick(NOTES.Education));
      if (chance(0.035)) add('income', 'Freelance', between(600000, 2800000, 50000), d, 'transfer', pick(['Logo design', 'Landing page', 'Telegram bot']));
      if (chance(0.015)) add('income', 'Gifts', between(200000, 1000000, 50000), d, 'cash', 'Birthday money 🎉');
    }

    // Monthly bills + scholarship for the last 6 months
    for (let m = -5; m <= 0; m++) {
      const month = shiftMonth(today.slice(0, 7), m);
      const billDate = `${month}-05`;
      const schDate = `${month}-10`;
      if (billDate <= today) {
        add('expense', 'Bills', between(180000, 260000), billDate, 'card', 'Phone + internet');
        add('expense', 'Bills', between(90000, 140000), billDate, 'card', 'Utilities');
      }
      if (schDate <= today) add('income', 'Scholarship', 850000, schDate, 'transfer', 'University scholarship');
    }

    // Bulk insert in chunks (parameterised)
    for (let i = 0; i < txs.length; i += 200) {
      const chunk = txs.slice(i, i + 200);
      const values = chunk.map((_, j) => `($${j * 7 + 1}, $${j * 7 + 2}, $${j * 7 + 3}, $${j * 7 + 4}, $${j * 7 + 5}, $${j * 7 + 6}, $${j * 7 + 7})`);
      await client.query(
        `INSERT INTO transactions (user_id, category_id, amount, type, method, note, occurred_on) VALUES ${values.join(',')}`,
        chunk.flat(),
      );
    }

    // Recurring: part-time salary (monthly) and gym (monthly), started 6 months ago
    const sixMonthsAgo = `${shiftMonth(today.slice(0, 7), -5)}-01`;
    await client.query(
      `INSERT INTO recurring_rules (user_id, category_id, type, amount, method, note, frequency, start_date, next_run)
       VALUES ($1, $2, 'income', 4500000, 'transfer', 'Part-time job salary', 'monthly', $4, $4),
              ($1, $3, 'expense', 250000, 'card', 'Gym membership', 'monthly', $5, $5),
              ($1, $6, 'expense', 69000, 'card', 'Spotify + iCloud', 'monthly', $7, $7)`,
      [user.id, cat['income:Salary'], cat['expense:Health'], sixMonthsAgo, `${shiftMonth(today.slice(0, 7), -5)}-03`, cat['expense:Fun'], `${shiftMonth(today.slice(0, 7), -5)}-15`],
    );

    // Budgets for this and last month
    for (const m of [shiftMonth(today.slice(0, 7), -1), today.slice(0, 7)]) {
      const budgets = [['Food', 1800000], ['Transport', 450000], ['Coffee', 500000], ['Shopping', 900000], ['Fun', 700000], ['Bills', 400000]];
      for (const [name, limit] of budgets) {
        await client.query('INSERT INTO budgets (user_id, category_id, month, limit_amount) VALUES ($1, $2, $3, $4)', [
          user.id,
          cat[`expense:${name}`],
          `${m}-01`,
          limit,
        ]);
      }
    }

    // Goals
    // Goals start empty; their saved amounts come from contributions (added after the transaction)
    await client.query(
      `INSERT INTO goals (user_id, title, target_amount, deadline) VALUES
        ($1, 'New laptop 💻', 9000000, $2),
        ($1, 'Summer trip to Samarkand 🕌', 3000000, $3),
        ($1, 'Emergency fund 🛟', 5000000, NULL)`,
      [user.id, addDays(today, 120), addDays(today, 200)],
    );

    console.log(`[seed] demo user ${EMAIL} rebuilt with ${txs.length} transactions`);
    return user.id;
  }).then(async (userId) => {
    await syncDue(userId);
    // Debts — created through the real service so balance entries are linked correctly
    const debts = require('../src/services/debtService');
    const aziz = await debts.create(userId, { personName: 'Aziz', direction: 'lent', amount: '300000', note: 'Concert tickets', givenOn: addDays(today, -20), dueDate: addDays(today, 10), recordInBalance: true });
    await debts.addPayment(userId, aziz.id, { amount: '100000', paidOn: addDays(today, -6), note: 'First part', recordInBalance: true });
    await debts.create(userId, { personName: 'Malika', direction: 'borrowed', amount: '400000', note: 'Rent help', givenOn: addDays(today, -12), dueDate: addDays(today, 2), recordInBalance: true });
    await debts.create(userId, { personName: 'Jasur', direction: 'lent', amount: '150000', note: 'Taxi + dinner', givenOn: addDays(today, -40), dueDate: addDays(today, -5), recordInBalance: true });
    const sardor = await debts.create(userId, { personName: 'Sardor', direction: 'borrowed', amount: '80000', note: 'Lunch money', givenOn: addDays(today, -30), dueDate: null, recordInBalance: true });
    await debts.addPayment(userId, sardor.id, { amount: '80000', paidOn: addDays(today, -25), note: null, recordInBalance: true });
    await debts.create(userId, { personName: 'Aziz', direction: 'borrowed', amount: '50000', note: 'Old debt from last year', givenOn: addDays(today, -200), dueDate: null, recordInBalance: false });
    console.log('[seed] demo debts added (5)');
    // Goal contributions through the real service (saved_amount stays = Σ deposits − Σ withdrawals)
    const goals = require('../src/services/goalService');
    const byTitle = Object.fromEntries((await goals.list(userId)).map((g) => [g.title, g.id]));
    const c = (title, type, amount, daysAgo, note, recordInBalance = false) =>
      goals.addContribution(userId, byTitle[title], { type, amount, occurredOn: addDays(today, -daysAgo), note, recordInBalance });
    await c('New laptop 💻', 'deposit', '2000000', 150, 'Started saving');
    await c('New laptop 💻', 'deposit', '2500000', 90, 'Freelance money');
    await c('New laptop 💻', 'deposit', '1650000', 20, 'Part of salary', true);
    await c('Summer trip to Samarkand 🕌', 'deposit', '1500000', 60, null);
    await c('Summer trip to Samarkand 🕌', 'withdraw', '300000', 12, 'Needed for bills', true);
    await c('Emergency fund 🛟', 'deposit', '3000000', 170, 'Opening balance');
    await c('Emergency fund 🛟', 'deposit', '2000000', 45, 'Topped up');
    console.log('[seed] demo goal contributions added (7)');
  });

  console.log(`[seed] login with ${EMAIL} / ${PASSWORD}`);
}

main()
  .then(() => pool.end())
  .catch((err) => {
    console.error('[seed] failed:', err);
    pool.end().finally(() => process.exit(1));
  });
