import "fake-indexeddb/auto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  applyMutationToSnapshot,
  commitMutation,
  flushPendingMutations,
  getLocalSnapshot,
  getPendingMutations,
  saveLocalSnapshot,
  type FinanceSnapshot,
  type OfflineMutation,
} from "@/lib/offline";

const snapshot: FinanceSnapshot = {
  userId: "user-1",
  updatedAt: "2026-07-27T00:00:00.000Z",
  transactions: [],
  reserves: [],
  budgets: [],
  categories: [
    {
      id: "category-1",
      user_id: null,
      name: "Food",
      type: "expense",
      icon: "utensils",
      sort_order: 1,
      active: true,
    },
  ],
  settings: {
    user_id: "user-1",
    currency: "AED",
    locale: "en-AE",
    timezone: "Asia/Dubai",
    theme: "dark",
    allow_negative_balance: false,
    hide_balance_by_default: false,
    first_day_of_week: 1,
    default_transaction_date: "today",
  },
};

const mutation = (
  value: Partial<OfflineMutation>,
): OfflineMutation => ({
  id: "mutation-1",
  userId: "user-1",
  table: "transactions",
  operation: "insert",
  createdAt: "2026-07-27T10:00:00.000Z",
  ...value,
});

describe("offline snapshot mutations", () => {
  it("adds a transaction and resolves its local category", () => {
    const result = applyMutationToSnapshot(
      snapshot,
      mutation({
        payload: {
          id: "transaction-1",
          user_id: "user-1",
          type: "expense",
          amount_minor: 2500,
          category_id: "category-1",
          description: "Lunch",
          note: null,
          transaction_date: "2026-07-27",
          created_at: "2026-07-27T10:00:00.000Z",
          updated_at: "2026-07-27T10:00:00.000Z",
        },
      }),
    );

    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].category).toEqual({
      name: "Food",
      icon: "utensils",
    });
  });

  it("updates settings locally", () => {
    const result = applyMutationToSnapshot(
      snapshot,
      mutation({
        table: "app_settings",
        operation: "update",
        payload: { currency: "USD" },
      }),
    );

    expect(result.settings.currency).toBe("USD");
  });

  it("removes records matching queued filters", () => {
    const seeded = applyMutationToSnapshot(
      snapshot,
      mutation({
        payload: {
          id: "transaction-1",
          user_id: "user-1",
          type: "expense",
          amount_minor: 2500,
          category_id: "category-1",
          description: null,
          note: null,
          transaction_date: "2026-07-27",
          created_at: "2026-07-27T10:00:00.000Z",
          updated_at: "2026-07-27T10:00:00.000Z",
        },
      }),
    );
    const result = applyMutationToSnapshot(
      seeded,
      mutation({
        operation: "delete",
        filters: { id: "transaction-1" },
      }),
    );

    expect(result.transactions).toHaveLength(0);
  });

  it("queues offline writes and flushes them after reconnecting", async () => {
    const userId = "offline-user";
    const offlineSnapshot = {
      ...structuredClone(snapshot),
      userId,
      settings: { ...snapshot.settings, user_id: userId },
    };
    await saveLocalSnapshot(offlineSnapshot);
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });

    const supabase = {
      from: () => ({
        upsert: async () => ({ error: null }),
      }),
    } as unknown as SupabaseClient;
    const result = await commitMutation(supabase, {
      userId,
      table: "transactions",
      operation: "insert",
      payload: {
        id: "offline-transaction",
        user_id: userId,
        type: "expense",
        amount_minor: 4200,
        category_id: "category-1",
        description: "Offline lunch",
        note: null,
        transaction_date: "2026-07-27",
        created_at: "2026-07-27T12:00:00.000Z",
        updated_at: "2026-07-27T12:00:00.000Z",
      },
    });

    expect(result.queued).toBe(true);
    expect((await getLocalSnapshot(userId))?.transactions).toHaveLength(1);
    expect(await getPendingMutations(userId)).toHaveLength(1);

    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: true,
    });
    const flush = await flushPendingMutations(supabase, userId);

    expect(flush.error).toBeNull();
    expect(flush.synced).toBe(1);
    expect(await getPendingMutations(userId)).toHaveLength(0);
  });
});
