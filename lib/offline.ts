import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AppSettings,
  Budget,
  Category,
  Reserve,
  Transaction,
} from "@/lib/types";

const DATABASE_NAME = "spenza-offline";
const DATABASE_VERSION = 1;
const SNAPSHOTS = "snapshots";
const OUTBOX = "outbox";

export type SyncState = "online" | "offline" | "pending" | "syncing";
export type OfflineTable =
  | "app_settings"
  | "budgets"
  | "categories"
  | "reserves"
  | "transactions";
export type OfflineOperation = "insert" | "update" | "delete" | "upsert";

export interface FinanceSnapshot {
  userId: string;
  updatedAt: string;
  transactions: Transaction[];
  categories: Category[];
  reserves: Reserve[];
  budgets: Budget[];
  settings: AppSettings;
}

export interface OfflineMutation {
  id: string;
  userId: string;
  table: OfflineTable;
  operation: OfflineOperation;
  payload?: Record<string, unknown> | Record<string, unknown>[];
  filters?: Record<string, string | number | boolean | null>;
  onConflict?: string;
  createdAt: string;
}

type MutationInput = Omit<OfflineMutation, "id" | "createdAt"> &
  Partial<Pick<OfflineMutation, "id" | "createdAt">>;

type MutationResult = {
  error: { message: string } | null;
  queued: boolean;
};

const requestResult = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const transactionDone = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });

const openDatabase = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SNAPSHOTS)) {
        database.createObjectStore(SNAPSHOTS, { keyPath: "userId" });
      }
      if (!database.objectStoreNames.contains(OUTBOX)) {
        const store = database.createObjectStore(OUTBOX, { keyPath: "id" });
        store.createIndex("by-created-at", "createdAt");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const withDatabase = async <T>(
  run: (database: IDBDatabase) => Promise<T>,
): Promise<T> => {
  const database = await openDatabase();
  try {
    return await run(database);
  } finally {
    database.close();
  }
};

export const getLocalSnapshot = async (userId: string) =>
  withDatabase(async (database) => {
    const transaction = database.transaction(SNAPSHOTS, "readonly");
    const result = await requestResult<FinanceSnapshot | undefined>(
      transaction.objectStore(SNAPSHOTS).get(userId),
    );
    await transactionDone(transaction);
    return result ?? null;
  });

export const saveLocalSnapshot = async (snapshot: FinanceSnapshot) =>
  withDatabase(async (database) => {
    const transaction = database.transaction(SNAPSHOTS, "readwrite");
    transaction.objectStore(SNAPSHOTS).put(snapshot);
    await transactionDone(transaction);
  });

const matches = (
  record: Record<string, unknown>,
  filters: OfflineMutation["filters"],
) =>
  !filters ||
  Object.entries(filters).every(([key, value]) => record[key] === value);

const asRecords = (payload: OfflineMutation["payload"]) =>
  Array.isArray(payload) ? payload : payload ? [payload] : [];

const withCategory = <
  T extends { category_id: string; category?: Category["id"] | unknown },
>(
  record: T,
  categories: Category[],
) => ({
  ...record,
  category:
    categories
      .filter((category) => category.id === record.category_id)
      .map(({ name, icon }) => ({ name, icon }))[0] ?? null,
});

export const applyMutationToSnapshot = (
  snapshot: FinanceSnapshot,
  mutation: OfflineMutation,
): FinanceSnapshot => {
  const next = structuredClone(snapshot);
  const now = mutation.createdAt;

  if (mutation.table === "app_settings") {
    if (mutation.operation === "update" && mutation.payload) {
      next.settings = {
        ...next.settings,
        ...(mutation.payload as Partial<AppSettings>),
      };
    }
    next.updatedAt = now;
    return next;
  }

  const key = mutation.table;
  const records = next[key] as unknown as Array<Record<string, unknown>>;

  if (mutation.operation === "delete") {
    next[key] = records.filter(
      (record) => !matches(record, mutation.filters),
    ) as never;
  } else if (mutation.operation === "update" && mutation.payload) {
    next[key] = records.map((record) =>
      matches(record, mutation.filters)
        ? { ...record, ...mutation.payload, updated_at: now }
        : record,
    ) as never;
  } else if (mutation.operation === "insert") {
    next[key] = [...records, ...asRecords(mutation.payload)] as never;
  } else if (mutation.operation === "upsert") {
    const incoming = asRecords(mutation.payload);
    const conflictKeys = (mutation.onConflict ?? "id").split(",");
    const retained = records.filter(
      (record) =>
        !incoming.some((candidate) =>
          conflictKeys.every((keyName) => record[keyName] === candidate[keyName]),
        ),
    );
    next[key] = [...retained, ...incoming] as never;
  }

  if (mutation.table === "transactions") {
    next.transactions = next.transactions.map((record) =>
      withCategory(record, next.categories),
    );
  }
  if (mutation.table === "budgets") {
    next.budgets = next.budgets.map((record) =>
      withCategory(record, next.categories),
    );
  }
  next.updatedAt = now;
  return next;
};

const putOutboxMutation = async (mutation: OfflineMutation) =>
  withDatabase(async (database) => {
    const transaction = database.transaction(OUTBOX, "readwrite");
    transaction.objectStore(OUTBOX).put(mutation);
    await transactionDone(transaction);
  });

const deleteOutboxMutation = async (id: string) =>
  withDatabase(async (database) => {
    const transaction = database.transaction(OUTBOX, "readwrite");
    transaction.objectStore(OUTBOX).delete(id);
    await transactionDone(transaction);
  });

export const getPendingMutations = async (userId: string) =>
  withDatabase(async (database) => {
    const transaction = database.transaction(OUTBOX, "readonly");
    const mutations = await requestResult<OfflineMutation[]>(
      transaction.objectStore(OUTBOX).getAll(),
    );
    await transactionDone(transaction);
    return mutations
      .filter((mutation) => mutation.userId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  });

const executeMutation = async (
  supabase: SupabaseClient,
  mutation: OfflineMutation,
) => {
  if (mutation.operation === "insert") {
    return supabase
      .from(mutation.table)
      .upsert(mutation.payload!, { onConflict: "id" });
  }
  if (mutation.operation === "upsert") {
    return supabase
      .from(mutation.table)
      .upsert(mutation.payload!, { onConflict: mutation.onConflict });
  }

  let query =
    mutation.operation === "update"
      ? supabase.from(mutation.table).update(mutation.payload!)
      : supabase.from(mutation.table).delete();
  for (const [key, value] of Object.entries(mutation.filters ?? {})) {
    query = query.eq(key, value);
  }
  return query;
};

const isConnectionError = (error: { message: string } | null) =>
  !navigator.onLine ||
  Boolean(
    error?.message.match(
      /failed to fetch|fetch failed|network|load failed|offline/i,
    ),
  );

const prepareMutation = (input: MutationInput): OfflineMutation => ({
  ...input,
  id: input.id ?? crypto.randomUUID(),
  createdAt: input.createdAt ?? new Date().toISOString(),
});

const applyLocally = async (mutation: OfflineMutation) => {
  const snapshot = await getLocalSnapshot(mutation.userId);
  if (snapshot) {
    await saveLocalSnapshot(applyMutationToSnapshot(snapshot, mutation));
  }
};

export const commitMutation = async (
  supabase: SupabaseClient,
  input: MutationInput,
): Promise<MutationResult> => {
  const mutation = prepareMutation(input);

  if (!navigator.onLine) {
    await applyLocally(mutation);
    await putOutboxMutation(mutation);
    return { error: null, queued: true };
  }

  const result = await executeMutation(supabase, mutation);
  if (result.error && isConnectionError(result.error)) {
    await applyLocally(mutation);
    await putOutboxMutation(mutation);
    return { error: null, queued: true };
  }
  if (result.error) return { error: result.error, queued: false };

  await applyLocally(mutation);
  return { error: null, queued: false };
};

export const flushPendingMutations = async (
  supabase: SupabaseClient,
  userId: string,
) => {
  if (!navigator.onLine) return { synced: 0, error: null };
  const pending = await getPendingMutations(userId);
  let synced = 0;
  for (const mutation of pending) {
    const result = await executeMutation(supabase, mutation);
    if (result.error) return { synced, error: result.error };
    await deleteOutboxMutation(mutation.id);
    synced += 1;
  }
  return { synced, error: null };
};
