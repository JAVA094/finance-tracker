# Flowly — User Guide

Flowly helps you see where your money goes. It's built for phones first, and works just as well on a laptop.

## 1. Get started

| I want to… | Do this |
|---|---|
| Just look around | Open the app → **Try the demo** (or on the login page **Enter demo**). The demo account `demo@flowly.app` / `Demo1234!` is pre-filled with ~6 months of sample data. |
| Create my own account | **Sign up** → name, email, password (8+ characters with a letter and a number). The strength meter shows how strong it is. You get 14 ready-made categories (Food 🍔, Transport 🚌, Salary 💼 …). |
| Log in | Email + password. Flowly keeps you signed in for 7 days on this device. |

## 2. Log a transaction (≈ 5 seconds)

1. Tap the big **+** button (bottom centre on phones, **Add transaction** in the sidebar on desktop, or press **N** on the keyboard).
2. Choose **Expense** or **Income**.
3. Type the amount on the keypad.
4. Tap an emoji category, then **Today** / **Yesterday** (or pick any date).
5. Optional: payment method, a note, a **receipt photo** (JPEG/PNG/WebP, compressed automatically).
6. **Save**. A toast confirms it and the dashboard updates.

Tap any transaction to **edit** or **delete** it.

## 3. Screens

| Screen | What it shows |
|---|---|
| **Dashboard** | Tap the **Monthly budget** card for a forecast and safe daily limit, or the **Spending by category** card for a month-by-month breakdown. Balance, this month's income/expense, logging streak 🔥, monthly budget ring, spending donut, savings goals, 6-month trend. **Recent** shows the last 5 transactions grouped by day: tap (or Enter) to edit, press Delete to remove; on a phone swipe a row left for Edit / Delete. **See all** opens Transactions |
| **Transactions** | Search, filter by type, category, dates; sort; grouped by day with daily totals; infinite scroll; **Export CSV** |
| **Budgets** | One card per category with a progress bar: green → amber at 80% → red at 100%. Use the month arrows; **Copy last month** to reuse limits. |
| **Debts** | Track money you **lent** (owed to you) and **borrowed** (you owe). The summary shows *I owe*, *Owed to me* and *Net*. Debts are grouped by person, with progress bars and due badges (red = overdue, amber = due within 3 days). Open a debt to **record a payment**: partial payments are fine, and it settles automatically at 100%. Untick *Also record in my balance* for old debts. Lending money never counts as spending in reports or budgets. |
| **Goals** | Every goal has **+ Add money** and **Withdraw**, including completed ones. Use the quick chips (+50 000 / +100 000 / +500 000, *Finish it*, *All*), a date and a note. Tick *Also record in my balance* to move the money in or out of your balance; it never counts as spending. You can't withdraw more than is saved. Saving more than the target is fine (shown as *extra*). Withdrawing below the target makes a goal active again. Tap a goal to see its history (green = deposit, coral = withdrawal) and delete entries. Confetti at 100% 🎉. On Home, tap a goal in the **Savings goals** card to jump straight to it. |
| **Reports** | Period chips (this month, last month, last 3 months, year, custom) + month picker; Overview / Categories / Patterns / Trends tabs; smart insights; 8 KPIs with change vs the previous period; daily bars + cumulative line; category donut + table with sparklines (tap to see its transactions); budget vs actual; payment methods; income sources; weekday chart, spending calendar, weekly breakdown; top expenses and merchants; subscriptions; 12-month trend; CSV of the period; Print / Save as PDF. Tap any day in the **Spending calendar** (or use the arrow keys + Enter) to see what you spent that day, ranked from the most to the least expensive, with a category split and ‹ › to move between days; tap a row to edit it, or *Add expense* on an empty day. Debt and savings moves are never counted |
| **Recurring** | Salary, rent, subscriptions: set once (weekly/monthly), and Flowly logs them automatically. Pause with the switch. |
| **Settings** | Name, currency (UZS / USD / EUR), theme (dark / light / system), categories (emoji + colour), password, log out, delete account |

## 4. Tips

* **Install it like an app**: in Chrome/Edge choose *Install Flowly* (or *Add to Home Screen* on iPhone). The app shell then opens offline too.
* **Streak**: log at least one transaction a day to keep the 🔥 going.
* **Keyboard**: <kbd>N</kbd> opens the add sheet, <kbd>Esc</kbd> closes dialogs, <kbd>Tab</kbd> moves through everything with a visible focus ring.
* **CSV** files open correctly in Excel and Google Sheets (UTF-8, emoji included).

## 5. Privacy & security

* Passwords are never stored — only a bcrypt hash.
* Your session token lives only in memory; the long-lived token is an HttpOnly cookie that JavaScript cannot read.
* Changing your password signs out every other device.
* **Delete account** permanently removes every transaction, budget, goal and receipt.
* The shared demo account can't change its password or be deleted.
