import { z } from "zod";

export const transactionSchema = z.object({
  type: z.enum(["income", "expense"]),
  amount_minor: z.number().int().positive("Enter an amount greater than zero"),
  category_id: z.string().uuid("Choose a category"),
  description: z.string().trim().max(120).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  transaction_date: z.string().date(),
});

export const reserveSchema = z.object({
  amount_minor: z.number().int().positive(),
  title: z.string().trim().min(1).max(100),
  note: z.string().trim().max(500).nullable().optional(),
  due_date: z.string().date().nullable().optional(),
});

export const backupSchema = z.object({
  version: z.literal(1),
  exported_at: z.string().datetime(),
  transactions: z.array(
    transactionSchema.extend({ id: z.string().uuid().optional() }),
  ),
  reserves: z.array(
    reserveSchema.extend({
      id: z.string().uuid().optional(),
      status: z.enum(["active", "paid", "released"]),
    }),
  ),
  budgets: z.array(
    z.object({
      category_id: z.string().uuid(),
      amount_minor: z.number().int().positive(),
      month: z.string(),
    }),
  ),
  settings: z.record(z.string(), z.unknown()),
});
