import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | undefined;

export const isSupabaseConfigured = () =>
  Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );

export const getSupabase = () => {
  if (!isSupabaseConfigured()) return null;
  client ??= createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        flowType: "implicit",
        detectSessionInUrl: false,
        persistSession: true,
      },
    },
  );
  return client;
};

export const verifyPasswordSignIn = async (email: string, password: string) => {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase is not configured");
  }
  const verificationClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
        storageKey: "spenza-auth-verification",
      },
    },
  );
  const authResult = await verificationClient.auth.signInWithPassword({
    email,
    password,
  });
  if (authResult.error || !authResult.data.session) {
    return { authResult, recordIds: null };
  }
  const [transactions, reserves, budgets] = await Promise.all([
    verificationClient.from("transactions").select("id"),
    verificationClient.from("reserves").select("id"),
    verificationClient.from("budgets").select("id"),
  ]);
  const recordError =
    transactions.error ?? reserves.error ?? budgets.error ?? null;
  return {
    authResult,
    recordIds: recordError
      ? null
      : {
          transactions: new Set(
            (transactions.data ?? []).map((item) => item.id),
          ),
          reserves: new Set((reserves.data ?? []).map((item) => item.id)),
          budgets: new Set((budgets.data ?? []).map((item) => item.id)),
        },
  };
};
