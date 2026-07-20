import { describe, expect, it } from "vitest";
import {
  budgetProgress,
  money,
  monthlyTotals,
  toMinor,
  totals,
} from "./finance";
import { backupSchema, transactionSchema } from "./validation";
import type { Budget, Reserve, Transaction } from "./types";

const tx = (
  type: "income" | "expense",
  amount_minor: number,
  date = "2026-07-10",
  category_id = "11111111-1111-4111-8111-111111111111",
): Transaction => ({
  id: crypto.randomUUID(),
  user_id: crypto.randomUUID(),
  type,
  amount_minor,
  category_id,
  description: null,
  note: null,
  transaction_date: date,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

describe("financial calculations", () => {
  it("calculates balance from income minus expenses", () => {
    expect(totals([tx("income", 500_00), tx("expense", 125_50)]).balance).toBe(
      374_50,
    );
  });

  it("subtracts only active reserves from safe to spend", () => {
    const reserves: Reserve[] = [
      {
        id: crypto.randomUUID(),
        user_id: crypto.randomUUID(),
        amount_minor: 100_00,
        title: "Rent",
        note: null,
        due_date: null,
        status: "active",
        created_at: "",
        updated_at: "",
      },
      {
        id: crypto.randomUUID(),
        user_id: crypto.randomUUID(),
        amount_minor: 50_00,
        title: "Old",
        note: null,
        due_date: null,
        status: "released",
        created_at: "",
        updated_at: "",
      },
    ];
    expect(totals([tx("income", 500_00)], reserves)).toMatchObject({
      reserved: 100_00,
      safeToSpend: 400_00,
    });
  });

  it("calculates income and expenses for only the selected month", () => {
    const result = monthlyTotals(
      [
        tx("income", 100_00),
        tx("expense", 25_00),
        tx("expense", 99_00, "2026-06-30"),
      ],
      new Date(2026, 6, 1),
    );
    expect(result.income).toBe(100_00);
    expect(result.expenses).toBe(25_00);
  });

  it("calculates category budget remaining", () => {
    const categoryId = "11111111-1111-4111-8111-111111111111";
    const budget = {
      id: crypto.randomUUID(),
      user_id: crypto.randomUUID(),
      category_id: categoryId,
      amount_minor: 200_00,
      month: "2026-07-01",
      created_at: "",
      updated_at: "",
    } satisfies Budget;
    expect(
      budgetProgress(
        budget,
        [tx("expense", 65_00, "2026-07-03", categoryId)],
        new Date(2026, 6, 1),
      ),
    ).toMatchObject({ spent: 65_00, remaining: 135_00 });
  });

  it("rounds decimal input to integer minor units and formats money", () => {
    expect(toMinor("85.505")).toBe(8551);
    expect(money(8550, "AED", "en-AE")).toContain("85.50");
  });
});

describe("validation", () => {
  it("rejects zero-value transactions", () => {
    const result = transactionSchema.safeParse({
      type: "expense",
      amount_minor: 0,
      category_id: "11111111-1111-4111-8111-111111111111",
      transaction_date: "2026-07-20",
    });
    expect(result.success).toBe(false);
  });

  it("rejects malformed backups", () => {
    expect(
      backupSchema.safeParse({ version: 9, transactions: [] }).success,
    ).toBe(false);
  });
});
