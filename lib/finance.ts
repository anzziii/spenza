import { endOfMonth, getDate, isSameMonth, parseISO } from "date-fns";
import type { Budget, Reserve, Transaction } from "./types";

export const money = (minor: number, currency = "AED", locale = "en-AE") =>
  new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
  }).format(minor / 100);

export const toMinor = (value: string | number) => {
  const parsed =
    typeof value === "number" ? value : Number(value.replace(/,/g, ""));
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 100);
};

export const totals = (
  transactions: Transaction[],
  reserves: Reserve[] = [],
) => {
  const income = transactions
    .filter((item) => item.type === "income")
    .reduce((sum, item) => sum + item.amount_minor, 0);
  const expenses = transactions
    .filter((item) => item.type === "expense")
    .reduce((sum, item) => sum + item.amount_minor, 0);
  const reserved = reserves
    .filter((item) => item.status === "active")
    .reduce((sum, item) => sum + item.amount_minor, 0);
  const balance = income - expenses;
  return {
    income,
    expenses,
    reserved,
    balance,
    safeToSpend: balance - reserved,
  };
};

export const monthlyTotals = (transactions: Transaction[], month: Date) => {
  const matching = transactions.filter((item) =>
    isSameMonth(parseISO(item.transaction_date), month),
  );
  return totals(matching);
};

export const budgetProgress = (
  budget: Budget,
  transactions: Transaction[],
  month: Date,
) => {
  const spent = transactions
    .filter(
      (item) =>
        item.type === "expense" &&
        item.category_id === budget.category_id &&
        isSameMonth(parseISO(item.transaction_date), month),
    )
    .reduce((sum, item) => sum + item.amount_minor, 0);
  return {
    spent,
    remaining: budget.amount_minor - spent,
    percent: budget.amount_minor
      ? Math.min(100, (spent / budget.amount_minor) * 100)
      : 0,
  };
};

export const spendingPace = (
  monthlyExpenses: number,
  totalBudget: number,
  now = new Date(),
) => {
  const elapsedDays = Math.max(1, getDate(now));
  const remainingDays = Math.max(0, getDate(endOfMonth(now)) - elapsedDays);
  const remainingBudget = totalBudget - monthlyExpenses;
  return {
    dailyAverage: Math.round(monthlyExpenses / elapsedDays),
    remainingDays,
    dailyAllowance:
      remainingDays > 0
        ? Math.max(0, Math.round(remainingBudget / remainingDays))
        : 0,
    projectedSpend: Math.round(
      (monthlyExpenses / elapsedDays) * getDate(endOfMonth(now)),
    ),
  };
};
