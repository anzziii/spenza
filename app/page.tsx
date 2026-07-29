"use client";

import Image from "next/image";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  ChartNoAxesColumnIncreasing,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  CloudOff,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileUp,
  Home,
  KeyRound,
  LogIn,
  Mail,
  MoreHorizontal,
  Pencil,
  PiggyBank,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Utensils,
  UserRound,
  WalletCards,
  X,
} from "lucide-react";
import { format, isToday, isYesterday, parseISO, startOfMonth } from "date-fns";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Toaster, toast } from "sonner";
import type {
  AuthChangeEvent,
  Session,
  User,
} from "@supabase/supabase-js";
import {
  backupSchema,
  reserveSchema,
  transactionSchema,
} from "@/lib/validation";
import {
  budgetProgress,
  money,
  monthlyTotals,
  spendingPace,
  toMinor,
  totals,
} from "@/lib/finance";
import {
  getSupabase,
  isSupabaseConfigured,
  verifyPasswordSignIn,
} from "@/lib/supabase";
import {
  commitMutation,
  flushPendingMutations,
  getLocalSnapshot,
  getPendingMutations,
  saveLocalSnapshot,
  type FinanceSnapshot,
  type SyncState,
} from "@/lib/offline";
import type {
  AppSettings,
  Budget,
  Category,
  Reserve,
  Transaction,
  TransactionType,
} from "@/lib/types";

type Tab = "home" | "activity" | "budget" | "settings";
type Sheet =
  "transaction" | "reserve" | "budget" | "transaction-detail" | "quick" | null;
type SessionUser = {
  id: string;
  email?: string;
  displayName?: string;
  isAnonymous: boolean;
};

const sessionUserFrom = (user: User | null): SessionUser | null => {
  if (!user) return null;
  const displayName = user.user_metadata?.display_name;
  return {
    id: user.id,
    email: user.email,
    displayName: typeof displayName === "string" ? displayName : undefined,
    isAnonymous: user.is_anonymous ?? !user.email,
  };
};

const defaultSettings: AppSettings = {
  user_id: "",
  currency: "AED",
  locale: "en-AE",
  timezone: "Asia/Dubai",
  theme: "dark",
  allow_negative_balance: false,
  hide_balance_by_default: false,
  first_day_of_week: 1,
  default_transaction_date: "today",
};

function categoryIcon(icon?: string, size = 19) {
  const key = icon ?? "";
  if (key.includes("food") || key.includes("utensils"))
    return <Utensils size={size} />;
  if (key.includes("salary") || key.includes("wallet"))
    return <WalletCards size={size} />;
  if (key.includes("bank") || key.includes("cash"))
    return <Banknote size={size} />;
  if (key.includes("receipt") || key.includes("bill"))
    return <ReceiptText size={size} />;
  return <CircleDollarSign size={size} />;
}

function Logo({ theme }: { theme: AppSettings["theme"] }) {
  const light = theme === "light";
  return (
    <Image
      className="logo"
      src={
        light
          ? "/spenza-logo-light-transparent.png"
          : "/spenza-logo-dark-transparent.png"
      }
      width={460}
      height={142}
      alt="Spenza"
      preload
      unoptimized
    />
  );
}

export default function SpenzaApp() {
  const supabase = getSupabase();
  const [loading, setLoading] = useState(isSupabaseConfigured());
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("home");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [transactionType, setTransactionType] =
    useState<TransactionType>("expense");
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [reserves, setReserves] = useState<Reserve[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [appSettings, setAppSettings] = useState<AppSettings>(defaultSettings);
  const [selectedMonth, setSelectedMonth] = useState(startOfMonth(new Date()));
  const [selectedTransaction, setSelectedTransaction] =
    useState<Transaction | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | TransactionType>("all");
  const [balanceVisible, setBalanceVisible] = useState(true);
  const [syncState, setSyncState] = useState<SyncState>(
    typeof navigator === "undefined" || navigator.onLine ? "online" : "offline",
  );

  const loadData = useCallback(async () => {
    if (!supabase) return;
    const sessionResult = await supabase.auth.getSession();
    const userId = sessionResult.data.session?.user.id;
    if (!userId) return;

    const applySnapshot = (snapshot: FinanceSnapshot) => {
      setTransactions(snapshot.transactions);
      setCategories(snapshot.categories);
      setReserves(snapshot.reserves);
      setBudgets(snapshot.budgets);
      setAppSettings(snapshot.settings);
      setBalanceVisible(!snapshot.settings.hide_balance_by_default);
    };

    let localSnapshot: FinanceSnapshot | null = null;
    try {
      localSnapshot = await getLocalSnapshot(userId);
      if (localSnapshot) applySnapshot(localSnapshot);
    } catch {
      // Online sync still works if browser storage is temporarily unavailable.
    }

    if (!navigator.onLine) {
      setSyncState("offline");
      return;
    }

    const pending = await getPendingMutations(userId).catch(() => []);
    if (pending.length) {
      setSyncState("syncing");
      const flushResult = await flushPendingMutations(supabase, userId);
      if (flushResult.error) {
        setSyncState("pending");
        toast.error("Some offline changes are still waiting to sync", {
          description: flushResult.error.message,
        });
        return;
      }
      if (flushResult.synced) {
        toast.success(
          `${flushResult.synced} offline ${flushResult.synced === 1 ? "change" : "changes"} synced`,
        );
      }
    }

    const [
      txResult,
      categoryResult,
      reserveResult,
      budgetResult,
      settingsResult,
    ] = await Promise.all([
      supabase
        .from("transactions")
        .select("*, category:categories(name, icon)")
        .order("transaction_date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("categories")
        .select("*")
        .eq("active", true)
        .order("type")
        .order("sort_order"),
      supabase
        .from("reserves")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("budgets")
        .select("*, category:categories(name, icon)")
        .order("month", { ascending: false }),
      supabase.from("app_settings").select("*").maybeSingle(),
    ]);
    const failed = [
      txResult,
      categoryResult,
      reserveResult,
      budgetResult,
      settingsResult,
    ].find((result) => result.error);
    if (failed?.error) {
      if (localSnapshot) {
        setSyncState("pending");
        toast.error("Showing the copy saved on this device", {
          description: "Spenza will try to sync again when the connection improves.",
        });
      } else {
        toast.error("Couldn’t sync your money", {
          description: failed.error.message,
        });
      }
      return;
    }
    const snapshot: FinanceSnapshot = {
      userId,
      updatedAt: new Date().toISOString(),
      transactions: (txResult.data ?? []) as Transaction[],
      categories: (categoryResult.data ?? []) as Category[],
      reserves: (reserveResult.data ?? []) as Reserve[],
      budgets: (budgetResult.data ?? []) as Budget[],
      settings: (settingsResult.data as AppSettings | null) ?? {
        ...defaultSettings,
        user_id: userId,
      },
    };
    applySnapshot(snapshot);
    await saveLocalSnapshot(snapshot).catch(() => undefined);
    setSyncState("online");
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;
    const bootstrapSession = async () => {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");
      let session: Session | null = null;

      if (accessToken && refreshToken) {
        const result = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        session = result.data.session;
        window.history.replaceState(
          {},
          document.title,
          window.location.pathname,
        );
        if (result.error)
          setAccessError(result.error.message);
      } else {
        const result = await supabase.auth.getSession();
        session = result.data.session;
        if (result.error) setAccessError(result.error.message);
      }

      const user = session?.user ?? null;
      setSessionUser(sessionUserFrom(user));
      if (user) await loadData();
      setLoading(false);
    };
    void bootstrapSession();
    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event: AuthChangeEvent, session: Session | null) => {
        const user = session?.user ?? null;
        setSessionUser(sessionUserFrom(user));
        if (user) setTimeout(() => void loadData(), 0);
      },
    );
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .register("/sw.js", {
            scope: "/",
            updateViaCache: "none",
        })
        .then((registration) => registration.update())
        .catch(() => undefined);
    }
    void navigator.storage?.persist?.().catch(() => undefined);
    return () => listener.subscription.unsubscribe();
  }, [supabase, loadData]);

  useEffect(() => {
    const handleOffline = () => setSyncState("offline");
    const handleOnline = () => {
      setSyncState("syncing");
      void loadData();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void loadData();
      }
    };
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [loadData]);

  useEffect(() => {
    const theme =
      appSettings.theme === "system"
        ? window.matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : appSettings.theme;
    document.documentElement.dataset.theme = theme;
  }, [appSettings.theme]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [tab]);

  const allTotals = useMemo(
    () => totals(transactions, reserves),
    [transactions, reserves],
  );
  const monthTotals = useMemo(
    () => monthlyTotals(transactions, selectedMonth),
    [transactions, selectedMonth],
  );
  const monthKey = format(selectedMonth, "yyyy-MM-01");
  const monthBudgets = useMemo(
    () => budgets.filter((item) => item.month === monthKey),
    [budgets, monthKey],
  );
  const totalBudget = monthBudgets.reduce(
    (sum, item) => sum + item.amount_minor,
    0,
  );
  const pace = spendingPace(monthTotals.expenses, totalBudget, new Date());
  const todaySpent = transactions
    .filter(
      (item) =>
        item.type === "expense" && isToday(parseISO(item.transaction_date)),
    )
    .reduce((sum, item) => sum + item.amount_minor, 0);

  if (loading)
    return (
      <div className="loading" aria-label="Loading Spenza">
        <div className="spinner" />
      </div>
    );
  if (!isSupabaseConfigured()) return <ConfigMissing />;
  if (!sessionUser || sessionUser.isAnonymous)
    return (
      <AccountGate
        account={sessionUser}
        accessError={accessError}
        transactions={transactions}
        reserves={reserves}
        budgets={budgets}
      />
    );

  const openTransaction = (type: TransactionType) => {
    setTransactionType(type);
    setSelectedTransaction(null);
    setSheet("transaction");
  };
  const showTransaction = (item: Transaction) => {
    setSelectedTransaction(item);
    setSheet("transaction-detail");
  };
  const visibleTransactions = transactions.filter((item) => {
    const matchesType = filter === "all" || item.type === filter;
    const haystack =
      `${item.description ?? ""} ${item.category?.name ?? ""} ${item.note ?? ""}`.toLowerCase();
    return matchesType && haystack.includes(search.toLowerCase());
  });

  return (
    <>
      <main className="app-shell">
        <header className="topbar">
          <div>
            <Logo theme={appSettings.theme} />
            <span className="sr-only">Personal finance tracker</span>
          </div>
          <div className="topbar-actions">
            {syncState !== "online" && (
              <span
                className={`sync-chip ${syncState}`}
                role="status"
                aria-live="polite"
              >
                {syncState === "syncing" ? (
                  <RefreshCw size={14} aria-hidden="true" />
                ) : (
                  <CloudOff size={14} aria-hidden="true" />
                )}
                {syncState === "offline"
                  ? "Offline"
                  : syncState === "pending"
                    ? "Needs sync"
                    : "Syncing"}
              </span>
            )}
            <button
              className="avatar"
              aria-label="Open settings"
              onClick={() => setTab("settings")}
            >
              <Image
                src="/spenza-mark-transparent.png"
                width={28}
                height={28}
                alt=""
                aria-hidden="true"
                unoptimized
              />
            </button>
          </div>
        </header>

        {tab === "home" && (
          <HomeScreen
            settings={appSettings}
            transactions={transactions}
            reserves={reserves}
            financials={allTotals}
            monthly={monthTotals}
            pace={pace}
            todaySpent={todaySpent}
            balanceVisible={balanceVisible}
            setBalanceVisible={setBalanceVisible}
            onAction={openTransaction}
            onReserve={() => setSheet("reserve")}
            onActivity={() => setTab("activity")}
            onTransaction={showTransaction}
          />
        )}
        {tab === "activity" && (
          <ActivityScreen
            settings={appSettings}
            month={selectedMonth}
            setMonth={setSelectedMonth}
            monthly={monthTotals}
            search={search}
            setSearch={setSearch}
            filter={filter}
            setFilter={setFilter}
            transactions={visibleTransactions}
            onTransaction={showTransaction}
          />
        )}
        {tab === "budget" && (
          <BudgetScreen
            settings={appSettings}
            month={selectedMonth}
            setMonth={setSelectedMonth}
            budgets={monthBudgets}
            transactions={transactions}
            reserves={reserves}
            totalBudget={totalBudget}
            monthlyExpenses={monthTotals.expenses}
            pace={pace}
            onAddBudget={() => setSheet("budget")}
            onAddReserve={() => setSheet("reserve")}
            onRefresh={loadData}
          />
        )}
        {tab === "settings" && (
          <SettingsScreen
            key={`${sessionUser.id}:${sessionUser.isAnonymous}`}
            account={sessionUser}
            syncState={syncState}
            settings={appSettings}
            setSettings={setAppSettings}
            categories={categories}
            transactions={transactions}
            reserves={reserves}
            budgets={budgets}
            onRefresh={loadData}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Primary navigation">
        <NavButton
          active={tab === "home"}
          label="Home"
          icon={<Home size={20} />}
          onClick={() => setTab("home")}
        />
        <NavButton
          active={tab === "activity"}
          label="Activity"
          icon={<ReceiptText size={20} />}
          onClick={() => setTab("activity")}
        />
        <button
          className="add-btn"
          aria-label="Add"
          onClick={() => setSheet("quick")}
        >
          <Plus size={26} />
        </button>
        <NavButton
          active={tab === "budget"}
          label="Budget"
          icon={<ChartNoAxesColumnIncreasing size={20} />}
          onClick={() => setTab("budget")}
        />
        <NavButton
          active={tab === "settings"}
          label="Settings"
          icon={<Settings size={20} />}
          onClick={() => setTab("settings")}
        />
      </nav>

      {sheet === "quick" && (
        <QuickSheet
          onClose={() => setSheet(null)}
          onAction={openTransaction}
          onReserve={() => setSheet("reserve")}
        />
      )}
      {sheet === "transaction" && (
        <TransactionSheet
          type={transactionType}
          categories={categories.filter(
            (item) => item.type === transactionType,
          )}
          settings={appSettings}
          balance={allTotals.balance}
          editing={selectedTransaction}
          onClose={() => setSheet(null)}
          onSaved={loadData}
        />
      )}
      {sheet === "reserve" && (
        <ReserveSheet onClose={() => setSheet(null)} onSaved={loadData} />
      )}
      {sheet === "budget" && (
        <BudgetSheet
          month={monthKey}
          categories={categories.filter((item) => item.type === "expense")}
          existing={monthBudgets}
          onClose={() => setSheet(null)}
          onSaved={loadData}
        />
      )}
      {sheet === "transaction-detail" && selectedTransaction && (
        <TransactionDetail
          item={selectedTransaction}
          categories={categories}
          settings={appSettings}
          onClose={() => setSheet(null)}
          onEdit={() => {
            setTransactionType(selectedTransaction.type);
            setSheet("transaction");
          }}
          onChanged={loadData}
        />
      )}
      <Toaster
        theme={appSettings.theme === "light" ? "light" : "dark"}
        position="top-center"
        richColors
      />
    </>
  );
}

function NavButton({
  active,
  label,
  icon,
  onClick,
}: {
  active: boolean;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      className={`nav-btn ${active ? "active" : ""}`}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function ConfigMissing() {
  return (
    <div className="auth">
      <div className="auth-card">
        <Logo theme="dark" />
        <h1>One connection away.</h1>
        <p>
          Spenza is ready, but its database environment variables have not been
          configured yet.
        </p>
      </div>
    </div>
  );
}

function AccountGate({
  account,
  accessError,
  transactions,
  reserves,
  budgets,
}: {
  account: SessionUser | null;
  accessError: string | null;
  transactions: Transaction[];
  reserves: Reserve[];
  budgets: Budget[];
}) {
  const supabase = getSupabase()!;
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const hasFinancialData =
    transactions.length > 0 || reserves.length > 0 || budgets.length > 0;
  const isLegacyAccount = Boolean(account?.isAnonymous && hasFinancialData);

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    let result: Awaited<ReturnType<typeof verifyPasswordSignIn>>;
    try {
      result = await verifyPasswordSignIn(
        email.trim().toLowerCase(),
        password,
      );
    } catch (error) {
      setBusy(false);
      toast.error("Could not verify this account", {
        description:
          error instanceof Error ? error.message : "Please try again online.",
      });
      return;
    }
    if (result.authResult.error) {
      setBusy(false);
      toast.error("Could not sign in", {
        description: result.authResult.error.message,
      });
      return;
    }
    const verifiedSession = result.authResult.data.session;
    const verifiedUser = result.authResult.data.user;
    if (!verifiedSession || !verifiedUser) {
      setBusy(false);
      toast.error("Could not verify this account");
      return;
    }
    const migratedRecordsMatch =
      result.recordIds !== null &&
      transactions.every((item) =>
        result.recordIds!.transactions.has(item.id),
      ) &&
      reserves.every((item) => result.recordIds!.reserves.has(item.id)) &&
      budgets.every((item) => result.recordIds!.budgets.has(item.id));
    if (
      account &&
      hasFinancialData &&
      verifiedUser.id !== account.id &&
      !migratedRecordsMatch
    ) {
      setBusy(false);
      toast.error("This is a different Spenza account", {
        description:
          "The records saved on this device were not touched. Create a protected account for these records instead.",
        duration: 9000,
      });
      return;
    }
    const sessionResult = await supabase.auth.setSession({
      access_token: verifiedSession.access_token,
      refresh_token: verifiedSession.refresh_token,
    });
    setBusy(false);
    if (sessionResult.error) {
      toast.error("Could not finish signing in", {
        description: sessionResult.error.message,
      });
      return;
    }
    setPassword("");
    toast.success("Signed in · loading your private records");
  };

  const signUp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!navigator.onLine) {
      toast.error("Connect to the internet to create an account");
      return;
    }
    const name = displayName.trim();
    const normalizedEmail = email.trim().toLowerCase();
    if (!name || !normalizedEmail) return;
    if (!isLegacyAccount && password.length < 8) {
      toast.error("Use at least 8 characters for your password");
      return;
    }
    setBusy(true);

    if (isLegacyAccount) {
      const result = await supabase.auth.updateUser(
        {
          email: normalizedEmail,
          data: { display_name: name },
        },
        { emailRedirectTo: window.location.origin },
      );
      setBusy(false);
      if (result.error) {
        toast.error("Account could not be protected", {
          description: result.error.message,
        });
        return;
      }
      await supabase
        .from("profiles")
        .update({ display_name: name })
        .eq("id", account!.id);
      toast.success("Check your email to protect these records", {
        description:
          "Open the confirmation link on this device. Nothing will be moved or deleted.",
        duration: 9000,
      });
      return;
    }

    const result = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        data: { display_name: name },
        emailRedirectTo: window.location.origin,
      },
    });
    setBusy(false);
    if (result.error) {
      toast.error("Account could not be created", {
        description: result.error.message,
      });
      return;
    }
    if (result.data.user?.identities?.length === 0) {
      toast.error("That email already has a Spenza account", {
        description: "Choose Sign in instead.",
      });
      setMode("signin");
      return;
    }
    setPassword("");
    toast.success("Check your email to finish creating your account", {
      description:
        "After confirming, return here and sign in with your password.",
      duration: 9000,
    });
  };

  const resetPassword = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      toast.error("Enter your email first");
      return;
    }
    setBusy(true);
    const result = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
      redirectTo: window.location.origin,
    });
    setBusy(false);
    if (result.error) {
      toast.error("Reset email not sent", {
        description: result.error.message,
      });
      return;
    }
    toast.success("Password reset email sent");
  };

  return (
    <div className="auth account-gate">
      <div className="auth-card account-gate-card">
        <Logo theme="dark" />
        <span className="eyebrow">Private by default</span>
        <h1>{mode === "signin" ? "Welcome back." : "Create your account."}</h1>
        <p>
          {mode === "signin"
            ? "Sign in before viewing balances or adding transactions."
            : isLegacyAccount
              ? "Protect the records already saved on this device."
              : "Your money stays private and separate from every other Spenza account."}
        </p>

        <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button
            className={mode === "signin" ? "active" : ""}
            type="button"
            role="tab"
            aria-selected={mode === "signin"}
            onClick={() => setMode("signin")}
          >
            Sign in
          </button>
          <button
            className={mode === "signup" ? "active" : ""}
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            onClick={() => setMode("signup")}
          >
            {isLegacyAccount ? "Protect records" : "Create account"}
          </button>
        </div>

        {mode === "signin" ? (
          <form className="auth-form" onSubmit={signIn}>
            <div className="field">
              <label htmlFor="gate-email">Email</label>
              <input
                id="gate-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="gate-password">Password</label>
              <input
                id="gate-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
            <button className="primary-btn" disabled={busy} type="submit">
              <LogIn size={18} />
              {busy ? "Signing in…" : "Sign in"}
            </button>
            <button
              className="text-btn auth-text-btn"
              type="button"
              disabled={busy}
              onClick={() => void resetPassword()}
            >
              Forgot password?
            </button>
          </form>
        ) : (
          <form className="auth-form" onSubmit={signUp}>
            <div className="field">
              <label htmlFor="gate-name">Profile name</label>
              <input
                id="gate-name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                autoComplete="name"
                maxLength={60}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="gate-signup-email">Email</label>
              <input
                id="gate-signup-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </div>
            {!isLegacyAccount && (
              <div className="field">
                <label htmlFor="gate-signup-password">Password</label>
                <input
                  id="gate-signup-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  placeholder="At least 8 characters"
                  required
                />
              </div>
            )}
            <button className="primary-btn" disabled={busy} type="submit">
              <ShieldCheck size={18} />
              {busy
                ? "Please wait…"
                : isLegacyAccount
                  ? "Protect these records"
                  : "Create private account"}
            </button>
          </form>
        )}

        {accessError && <p className="form-error">{accessError}</p>}
        <div className="auth-trust">
          <ShieldCheck size={16} />
          Separate account · encrypted connection · offline-ready after sign-in
        </div>
      </div>
      <Toaster theme="dark" position="top-center" richColors />
    </div>
  );
}

function HomeScreen({
  settings,
  transactions,
  reserves,
  financials,
  monthly,
  pace,
  todaySpent,
  balanceVisible,
  setBalanceVisible,
  onAction,
  onReserve,
  onActivity,
  onTransaction,
}: {
  settings: AppSettings;
  transactions: Transaction[];
  reserves: Reserve[];
  financials: ReturnType<typeof totals>;
  monthly: ReturnType<typeof monthlyTotals>;
  pace: ReturnType<typeof spendingPace>;
  todaySpent: number;
  balanceVisible: boolean;
  setBalanceVisible: (value: boolean) => void;
  onAction: (type: TransactionType) => void;
  onReserve: () => void;
  onActivity: () => void;
  onTransaction: (item: Transaction) => void;
}) {
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return (
    <div className="grid home-grid">
      <section className="stack">
        <div>
          <span className="eyebrow">{format(new Date(), "MMMM yyyy")}</span>
          <h1 className="page-title">{greeting}</h1>
        </div>
        <article className="card hero">
          <div className="hero-head">
            <span className="eyebrow">Available balance</span>
            <button
              className="icon-btn"
              aria-label={balanceVisible ? "Hide balance" : "Show balance"}
              onClick={() => setBalanceVisible(!balanceVisible)}
            >
              {balanceVisible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          <div className="balance">
            {balanceVisible
              ? money(financials.balance, settings.currency, settings.locale)
              : "••••••"}
          </div>
          <div className="muted">Income minus every expense</div>
          <div className="safe">
            <ShieldCheck size={16} />{" "}
            {balanceVisible
              ? `${money(financials.safeToSpend, settings.currency, settings.locale)} safe to spend`
              : "Safe to spend hidden"}
          </div>
        </article>
        <div className="quick-actions">
          <button
            className="quick-action primary"
            onClick={() => onAction("income")}
          >
            <ArrowDownLeft />
            <span>Add money</span>
          </button>
          <button className="quick-action" onClick={() => onAction("expense")}>
            <ArrowUpRight />
            <span>Spend</span>
          </button>
          <button className="quick-action" onClick={onReserve}>
            <PiggyBank />
            <span>Reserve</span>
          </button>
        </div>
        <section className="card">
          <div className="section-head">
            <h2>Monthly pulse</h2>
            <span className="eyebrow">{format(new Date(), "MMM")}</span>
          </div>
          <div className="summary">
            <div className="metric">
              <span className="muted">Income</span>
              <strong className="income">
                {money(monthly.income, settings.currency, settings.locale)}
              </strong>
            </div>
            <div className="metric">
              <span className="muted">Spent</span>
              <strong className="expense">
                {money(monthly.expenses, settings.currency, settings.locale)}
              </strong>
            </div>
            <div className="metric">
              <span className="muted">Net change</span>
              <strong>
                {money(monthly.balance, settings.currency, settings.locale)}
              </strong>
            </div>
          </div>
        </section>
      </section>
      <aside className="stack">
        <section className="card">
          <div className="section-head">
            <h2>Spending pace</h2>
            <ChartNoAxesColumnIncreasing size={19} className="muted" />
          </div>
          <div className="pace-row">
            <div className="pace-item">
              <span className="eyebrow">Today</span>
              <b>{money(todaySpent, settings.currency, settings.locale)}</b>
            </div>
            <div className="pace-item">
              <span className="eyebrow">Daily avg.</span>
              <b>
                {money(pace.dailyAverage, settings.currency, settings.locale)}
              </b>
            </div>
            <div className="pace-item">
              <span className="eyebrow">Allowance</span>
              <b>
                {pace.dailyAllowance
                  ? money(
                      pace.dailyAllowance,
                      settings.currency,
                      settings.locale,
                    )
                  : "No budget"}
              </b>
            </div>
          </div>
        </section>
        <section className="card">
          <div className="section-head">
            <h2>Reserved</h2>
            <span className="eyebrow">
              {reserves.filter((item) => item.status === "active").length}{" "}
              active
            </span>
          </div>
          <div className="balance" style={{ fontSize: 30, margin: "8px 0" }}>
            {money(financials.reserved, settings.currency, settings.locale)}
          </div>
          <p className="muted" style={{ marginBottom: 0 }}>
            Still in your balance, protected from everyday spending.
          </p>
        </section>
        <section className="card">
          <div className="section-head">
            <h2>Recent activity</h2>
            <button className="text-btn" onClick={onActivity}>
              View all
            </button>
          </div>
          {transactions.length ? (
            transactions
              .slice(0, 5)
              .map((item) => (
                <TransactionRow
                  key={item.id}
                  item={item}
                  settings={settings}
                  onClick={() => onTransaction(item)}
                />
              ))
          ) : (
            <div className="empty">
              <strong>Your activity starts here</strong>Add money to establish
              your opening balance.
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}

function ActivityScreen({
  settings,
  month,
  setMonth,
  monthly,
  search,
  setSearch,
  filter,
  setFilter,
  transactions,
  onTransaction,
}: {
  settings: AppSettings;
  month: Date;
  setMonth: (date: Date) => void;
  monthly: ReturnType<typeof monthlyTotals>;
  search: string;
  setSearch: (value: string) => void;
  filter: "all" | TransactionType;
  setFilter: (value: "all" | TransactionType) => void;
  transactions: Transaction[];
  onTransaction: (item: Transaction) => void;
}) {
  return (
    <section>
      <span className="eyebrow">Money in motion</span>
      <h1 className="page-title">Activity</h1>
      <MonthPicker value={month} onChange={setMonth} />
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="summary">
          <div className="metric">
            <span className="muted">Money in</span>
            <strong className="income">
              {money(monthly.income, settings.currency, settings.locale)}
            </strong>
          </div>
          <div className="metric">
            <span className="muted">Money out</span>
            <strong className="expense">
              {money(monthly.expenses, settings.currency, settings.locale)}
            </strong>
          </div>
          <div className="metric">
            <span className="muted">Net</span>
            <strong>
              {money(monthly.balance, settings.currency, settings.locale)}
            </strong>
          </div>
        </div>
      </div>
      <div style={{ position: "relative" }}>
        <Search
          size={18}
          className="muted"
          style={{ position: "absolute", left: 15, top: 15 }}
        />
        <input
          className="search"
          style={{ paddingLeft: 44 }}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search description or category"
          aria-label="Search transactions"
        />
      </div>
      <div className="toolbar">
        {(["all", "income", "expense"] as const).map((value) => (
          <button
            key={value}
            className={`pill ${filter === value ? "active" : ""}`}
            onClick={() => setFilter(value)}
          >
            {value[0].toUpperCase() + value.slice(1)}
          </button>
        ))}
      </div>
      <div className="card">
        {transactions.length ? (
          transactions.map((item) => (
            <TransactionRow
              key={item.id}
              item={item}
              settings={settings}
              onClick={() => onTransaction(item)}
            />
          ))
        ) : (
          <div className="empty">
            <strong>No matching transactions</strong>Try another search or add
            your first transaction.
          </div>
        )}
      </div>
    </section>
  );
}

function BudgetScreen({
  settings,
  month,
  setMonth,
  budgets,
  transactions,
  reserves,
  totalBudget,
  monthlyExpenses,
  pace,
  onAddBudget,
  onAddReserve,
  onRefresh,
}: {
  settings: AppSettings;
  month: Date;
  setMonth: (date: Date) => void;
  budgets: Budget[];
  transactions: Transaction[];
  reserves: Reserve[];
  totalBudget: number;
  monthlyExpenses: number;
  pace: ReturnType<typeof spendingPace>;
  onAddBudget: () => void;
  onAddReserve: () => void;
  onRefresh: () => Promise<void>;
}) {
  const supabase = getSupabase();
  const activeReserves = reserves.filter((item) => item.status === "active");
  const setReserveStatus = async (
    item: Reserve,
    status: "released" | "paid",
  ) => {
    const result = await commitMutation(supabase!, {
      userId: settings.user_id,
      table: "reserves",
      operation: "update",
      payload: { status },
      filters: { id: item.id },
    });
    if (result.error) toast.error(result.error.message);
    else {
      toast.success(
        result.queued
          ? "Saved offline · waiting to sync"
          : status === "paid"
            ? "Reserve marked paid"
            : "Money released",
      );
      await onRefresh();
    }
  };
  return (
    <section>
      <span className="eyebrow">Plan with confidence</span>
      <h1 className="page-title">Budget</h1>
      <MonthPicker value={month} onChange={setMonth} />
      <section className="card" style={{ marginBottom: 16 }}>
        <div className="section-head">
          <h2>Monthly plan</h2>
          <button className="text-btn" onClick={onAddBudget}>
            Add budget
          </button>
        </div>
        <div className="summary">
          <div className="metric">
            <span className="muted">Budget</span>
            <strong>
              {money(totalBudget, settings.currency, settings.locale)}
            </strong>
          </div>
          <div className="metric">
            <span className="muted">Spent</span>
            <strong className="expense">
              {money(monthlyExpenses, settings.currency, settings.locale)}
            </strong>
          </div>
          <div className="metric">
            <span className="muted">Per day</span>
            <strong>
              {pace.dailyAllowance
                ? money(pace.dailyAllowance, settings.currency, settings.locale)
                : "—"}
            </strong>
          </div>
        </div>
      </section>
      <div className="grid home-grid">
        <div className="stack">
          <div className="section-head">
            <h2>Categories</h2>
            <span className="eyebrow">{pace.remainingDays} days left</span>
          </div>
          {budgets.length ? (
            budgets.map((item) => {
              const progress = budgetProgress(item, transactions, month);
              return (
                <article className="budget-card" key={item.id}>
                  <div className="budget-top">
                    <div>
                      <span className="eyebrow">
                        {item.category?.name ?? "Category"}
                      </span>
                      <h3 style={{ margin: "5px 0" }}>
                        {money(
                          item.amount_minor,
                          settings.currency,
                          settings.locale,
                        )}
                      </h3>
                    </div>
                    <div className="tx-icon">
                      {categoryIcon(item.category?.icon)}
                    </div>
                  </div>
                  <div
                    className={`progress ${progress.remaining < 0 ? "over" : ""}`}
                  >
                    <span style={{ width: `${progress.percent}%` }} />
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 13,
                    }}
                  >
                    <span className="muted">
                      {money(
                        progress.spent,
                        settings.currency,
                        settings.locale,
                      )}{" "}
                      spent
                    </span>
                    <span className={progress.remaining < 0 ? "expense" : ""}>
                      {money(
                        progress.remaining,
                        settings.currency,
                        settings.locale,
                      )}{" "}
                      left
                    </span>
                  </div>
                </article>
              );
            })
          ) : (
            <div className="card empty">
              <strong>Give every dirham a job</strong>Add category budgets to
              unlock a daily allowance.
            </div>
          )}
        </div>
        <div className="stack">
          <div className="section-head">
            <h2>Reserves</h2>
            <button className="text-btn" onClick={onAddReserve}>
              New reserve
            </button>
          </div>
          {activeReserves.length ? (
            activeReserves.map((item) => (
              <article className="reserve-card" key={item.id}>
                <div className="reserve-top">
                  <div>
                    <span className="eyebrow">Protected money</span>
                    <h3 style={{ margin: "5px 0" }}>{item.title}</h3>
                    <span className="muted">
                      {item.due_date
                        ? `Due ${format(parseISO(item.due_date), "d MMM")}`
                        : "No due date"}
                    </span>
                  </div>
                  <strong>
                    {money(
                      item.amount_minor,
                      settings.currency,
                      settings.locale,
                    )}
                  </strong>
                </div>
                <div className="row-actions">
                  <button
                    className="small-btn"
                    onClick={() => void setReserveStatus(item, "released")}
                  >
                    Release
                  </button>
                  <button
                    className="small-btn"
                    onClick={() => void setReserveStatus(item, "paid")}
                  >
                    Mark paid
                  </button>
                </div>
              </article>
            ))
          ) : (
            <div className="card empty">
              <strong>No active reserves</strong>Set money aside without
              counting it as spent.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function SettingsScreen({
  account,
  syncState,
  settings,
  setSettings,
  categories,
  transactions,
  reserves,
  budgets,
  onRefresh,
}: {
  account: SessionUser;
  syncState: SyncState;
  settings: AppSettings;
  setSettings: (value: AppSettings) => void;
  categories: Category[];
  transactions: Transaction[];
  reserves: Reserve[];
  budgets: Budget[];
  onRefresh: () => Promise<void>;
}) {
  const supabase = getSupabase();
  const [accountMode, setAccountMode] = useState<
    "protect" | "signin" | "password"
  >(account.isAnonymous ? "protect" : "password");
  const [displayName, setDisplayName] = useState(account.displayName ?? "");
  const [accountEmail, setAccountEmail] = useState(account.email ?? "");
  const [accountPassword, setAccountPassword] = useState("");
  const [accountBusy, setAccountBusy] = useState(false);
  const hasFinancialData =
    transactions.length > 0 || reserves.length > 0 || budgets.length > 0;

  const accountError = (error: { message: string }) => {
    const manualLinking = /manual linking|identity.*link/i.test(error.message);
    toast.error("Account could not be updated", {
      description: manualLinking
        ? "Account protection is being enabled. Please try again shortly."
        : error.message,
    });
  };

  const protectAccount = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!navigator.onLine) {
      toast.error("Connect to the internet to protect your account");
      return;
    }
    const name = displayName.trim();
    const email = accountEmail.trim().toLowerCase();
    if (!name || !email) return;
    if (!hasFinancialData && accountPassword.length < 8) {
      toast.error("Use at least 8 characters for your password");
      return;
    }
    setAccountBusy(true);
    if (!hasFinancialData) {
      const signUpResult = await supabase!.auth.signUp({
        email,
        password: accountPassword,
        options: {
          data: { display_name: name },
          emailRedirectTo: window.location.origin,
        },
      });
      setAccountBusy(false);
      if (signUpResult.error) {
        toast.error("Account could not be created", {
          description: signUpResult.error.message,
        });
        return;
      }
      if (signUpResult.data.user?.identities?.length === 0) {
        toast.error("That email already has a Spenza account", {
          description: "Choose “Already protected? Sign in” instead.",
        });
        setAccountMode("signin");
        return;
      }
      setAccountPassword("");
      toast.success("Check your email to finish creating your account", {
        description:
          "Confirm the email on this device, then sign in with the password you chose.",
        duration: 9000,
      });
      return;
    }
    const result = await supabase!.auth.updateUser(
      {
        email,
        data: { display_name: name },
      },
      { emailRedirectTo: window.location.origin },
    );
    if (result.error) {
      accountError(result.error);
      setAccountBusy(false);
      return;
    }
    const profileResult = await supabase!
      .from("profiles")
      .update({ display_name: name })
      .eq("id", account.id);
    setAccountBusy(false);
    if (profileResult.error) {
      toast.error("Your login email was saved, but the profile name was not", {
        description: profileResult.error.message,
      });
      return;
    }
    toast.success("Check your email to protect this account", {
      description:
        "Open the confirmation link on this device. Your existing records will stay attached.",
      duration: 9000,
    });
  };

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccountBusy(true);
    let result: Awaited<ReturnType<typeof verifyPasswordSignIn>>;
    try {
      result = await verifyPasswordSignIn(
        accountEmail.trim().toLowerCase(),
        accountPassword,
      );
    } catch (error) {
      setAccountBusy(false);
      toast.error("Could not verify this account", {
        description:
          error instanceof Error ? error.message : "Please try again online.",
      });
      return;
    }
    if (result.authResult.error) {
      setAccountBusy(false);
      toast.error("Could not sign in", {
        description: result.authResult.error.message,
      });
      return;
    }
    const verifiedSession = result.authResult.data.session;
    const verifiedUser = result.authResult.data.user;
    if (!verifiedSession || !verifiedUser) {
      setAccountBusy(false);
      toast.error("Could not verify this account");
      return;
    }
    const migratedRecordsMatch =
      result.recordIds !== null &&
      transactions.every((item) =>
        result.recordIds!.transactions.has(item.id),
      ) &&
      reserves.every((item) => result.recordIds!.reserves.has(item.id)) &&
      budgets.every((item) => result.recordIds!.budgets.has(item.id));
    if (
      hasFinancialData &&
      verifiedUser.id !== account.id &&
      !migratedRecordsMatch
    ) {
      setAccountBusy(false);
      toast.error("This is a different Spenza account", {
        description:
          "Your records on this device were not touched. Use “Protect this account” with the email originally linked to these records.",
        duration: 9000,
      });
      return;
    }
    const sessionResult = await supabase!.auth.setSession({
      access_token: verifiedSession.access_token,
      refresh_token: verifiedSession.refresh_token,
    });
    setAccountBusy(false);
    if (sessionResult.error) {
      toast.error("Could not finish signing in", {
        description: sessionResult.error.message,
      });
      return;
    }
    setAccountPassword("");
    toast.success(
      verifiedUser.id === account.id || migratedRecordsMatch
        ? "Account restored · your records stayed in place"
        : "Signed in · loading your private records",
    );
  };

  const setPassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (accountPassword.length < 8) {
      toast.error("Use at least 8 characters for your password");
      return;
    }
    setAccountBusy(true);
    const result = await supabase!.auth.updateUser({
      password: accountPassword,
    });
    setAccountBusy(false);
    if (result.error) {
      toast.error("Password not saved", { description: result.error.message });
      return;
    }
    setAccountPassword("");
    toast.success("Password saved · this account can now be used on any device");
  };

  const sendPasswordReset = async () => {
    const email = accountEmail.trim().toLowerCase();
    if (!email) {
      toast.error("Enter your email first");
      return;
    }
    setAccountBusy(true);
    const result = await supabase!.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin,
    });
    setAccountBusy(false);
    if (result.error) {
      toast.error("Reset email not sent", { description: result.error.message });
      return;
    }
    toast.success("Password reset email sent");
  };

  const signOut = async () => {
    if (syncState !== "online") {
      toast.error("Reconnect before signing out", {
        description: "This keeps any offline changes safely attached to you.",
      });
      return;
    }
    if (!window.confirm("Sign out on this device?")) return;
    setAccountBusy(true);
    const result = await supabase!.auth.signOut({ scope: "local" });
    setAccountBusy(false);
    if (result.error) {
      toast.error("Could not sign out", { description: result.error.message });
    }
  };

  const update = async (patch: Partial<AppSettings>) => {
    const previous = settings;
    const next = { ...settings, ...patch };
    setSettings(next);
    const result = await commitMutation(supabase!, {
      userId: settings.user_id,
      table: "app_settings",
      operation: "update",
      payload: patch,
      filters: { user_id: settings.user_id },
    });
    if (result.error) {
      setSettings(previous);
      toast.error("Setting not saved", {
        description: result.error.message,
      });
    } else {
      toast.success(
        result.queued ? "Saved offline · waiting to sync" : "Setting saved",
      );
    }
  };
  const download = (name: string, body: string, type: string) => {
    const url = URL.createObjectURL(new Blob([body], { type }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const exportJson = () =>
    download(
      `spenza-backup-${format(new Date(), "yyyy-MM-dd")}.json`,
      JSON.stringify(
        {
          version: 1,
          exported_at: new Date().toISOString(),
          transactions,
          reserves,
          budgets,
          settings,
        },
        null,
        2,
      ),
      "application/json",
    );
  const exportCsv = () => {
    const rows = [
      ["date", "type", "amount_minor", "category", "description", "note"],
      ...transactions.map((item) => [
        item.transaction_date,
        item.type,
        String(item.amount_minor),
        item.category?.name ?? "",
        item.description ?? "",
        item.note ?? "",
      ]),
    ];
    download(
      `spenza-transactions-${format(new Date(), "yyyy-MM-dd")}.csv`,
      rows
        .map((row) =>
          row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(","),
        )
        .join("\n"),
      "text/csv",
    );
  };
  const importJson = async (file: File) => {
    try {
      const parsed = backupSchema.parse(JSON.parse(await file.text()));
      if (
        !window.confirm(
          `Import ${parsed.transactions.length} transactions, ${parsed.reserves.length} reserves and ${parsed.budgets.length} budgets? Existing data will remain.`,
        )
      )
        return;
      const userId = settings.user_id;
      const now = new Date().toISOString();
      const txRows = parsed.transactions.map((entry) => {
        const { id, ...item } = entry;
        void id;
        return {
          ...item,
          id: crypto.randomUUID(),
          user_id: userId,
          created_at: now,
          updated_at: now,
        };
      });
      const reserveRows = parsed.reserves.map((entry) => {
        const { id, ...item } = entry;
        void id;
        return {
          ...item,
          id: crypto.randomUUID(),
          user_id: userId,
          created_at: now,
          updated_at: now,
        };
      });
      const budgetRows = parsed.budgets.map((item) => ({
        ...item,
        id: crypto.randomUUID(),
        user_id: userId,
        created_at: now,
        updated_at: now,
      }));
      const mutations = [
        txRows.length
          ? await commitMutation(supabase!, {
              userId,
              table: "transactions",
              operation: "insert",
              payload: txRows,
            })
          : null,
        reserveRows.length
          ? await commitMutation(supabase!, {
              userId,
              table: "reserves",
              operation: "insert",
              payload: reserveRows,
            })
          : null,
        budgetRows.length
          ? await commitMutation(supabase!, {
              userId,
              table: "budgets",
              operation: "upsert",
              payload: budgetRows,
              onConflict: "user_id,category_id,month",
            })
          : null,
      ].filter((result) => result !== null);
      const failed = mutations.find((result) => result.error);
      if (failed?.error) throw failed.error;
      toast.success(
        mutations.some((result) => result.queued)
          ? "Backup saved offline · waiting to sync"
          : "Backup imported",
      );
      await onRefresh();
    } catch (error) {
      toast.error("Invalid backup", {
        description:
          error instanceof Error
            ? error.message
            : "The file could not be imported.",
      });
    }
  };
  const reset = async () => {
    if (
      window.prompt(
        "Type RESET to permanently delete all financial records",
      ) !== "RESET"
    )
      return;
    const results = await Promise.all(
      (["transactions", "reserves", "budgets"] as const).map((table) =>
        commitMutation(supabase!, {
          userId: settings.user_id,
          table,
          operation: "delete",
          filters: { user_id: settings.user_id },
        }),
      ),
    );
    const failed = results.find((item) => item.error);
    if (failed?.error) toast.error(failed.error.message);
    else {
      toast.success(
        results.some((result) => result.queued)
          ? "Reset saved offline · waiting to sync"
          : "All financial records reset",
      );
      await onRefresh();
    }
  };
  const addCategory = async () => {
    const name = window.prompt("New expense category name");
    if (!name?.trim()) return;
    const now = new Date().toISOString();
    const result = await commitMutation(supabase!, {
      userId: settings.user_id,
      table: "categories",
      operation: "insert",
      payload: {
        id: crypto.randomUUID(),
        user_id: settings.user_id,
        name: name.trim(),
        type: "expense",
        icon: "circle-dollar-sign",
        sort_order: 999,
        active: true,
        created_at: now,
        updated_at: now,
      },
    });
    if (result.error) toast.error(result.error.message);
    else {
      toast.success(
        result.queued
          ? "Category saved offline · waiting to sync"
          : "Category added",
      );
      await onRefresh();
    }
  };
  return (
    <section>
      <span className="eyebrow">Make Spenza yours</span>
      <h1 className="page-title">Settings</h1>
      <div className="stack">
        <section>
          <div className="section-head">
            <h2>Account</h2>
            <span className={`account-badge ${account.isAnonymous ? "" : "protected"}`}>
              {account.isAnonymous ? "Temporary" : "Protected"}
            </span>
          </div>
          <div className="account-card">
            <div className="account-summary">
              <span className="account-icon">
                {account.isAnonymous ? (
                  <UserRound size={21} />
                ) : (
                  <ShieldCheck size={21} />
                )}
              </span>
              <div>
                <strong>
                  {account.displayName ||
                    account.email ||
                    "Your private Spenza account"}
                </strong>
                <p className="muted">
                  {account.isAnonymous
                    ? "Your records are private, but access currently depends on this device."
                    : `${account.email} · Your records can be restored on another device.`}
                </p>
              </div>
            </div>

            {account.isAnonymous && accountMode === "protect" && (
              <form className="account-form" onSubmit={protectAccount}>
                <div className="field">
                  <label htmlFor="profile-name">Profile name</label>
                  <input
                    id="profile-name"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    autoComplete="name"
                    maxLength={60}
                    placeholder="Your name"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="protect-email">Email</label>
                  <input
                    id="protect-email"
                    type="email"
                    value={accountEmail}
                    onChange={(event) => setAccountEmail(event.target.value)}
                    autoComplete="email"
                    placeholder="you@example.com"
                    required
                  />
                </div>
                {!hasFinancialData && (
                  <div className="field">
                    <label htmlFor="create-password">Password</label>
                    <input
                      id="create-password"
                      type="password"
                      value={accountPassword}
                      onChange={(event) =>
                        setAccountPassword(event.target.value)
                      }
                      autoComplete="new-password"
                      minLength={8}
                      placeholder="At least 8 characters"
                      required
                    />
                  </div>
                )}
                <button
                  className="primary-btn account-primary"
                  disabled={accountBusy}
                  type="submit"
                >
                  <Mail size={18} />
                  {accountBusy
                    ? "Sending…"
                    : hasFinancialData
                      ? "Protect my existing data"
                      : "Create account"}
                </button>
                <p className="account-note">
                  {hasFinancialData
                    ? "We upgrade this exact account—your balances, history and offline records do not move."
                    : "Your account will be private and available on any device after email confirmation."}
                </p>
                <button
                  className="text-btn account-link"
                  type="button"
                  onClick={() => setAccountMode("signin")}
                >
                  Already protected? Sign in
                </button>
              </form>
            )}

            {account.isAnonymous && accountMode === "signin" && (
              <form className="account-form" onSubmit={signIn}>
                <div className="field">
                  <label htmlFor="signin-email">Email</label>
                  <input
                    id="signin-email"
                    type="email"
                    value={accountEmail}
                    onChange={(event) => setAccountEmail(event.target.value)}
                    autoComplete="username"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="signin-password">Password</label>
                  <input
                    id="signin-password"
                    type="password"
                    value={accountPassword}
                    onChange={(event) => setAccountPassword(event.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </div>
                <button
                  className="primary-btn account-primary"
                  disabled={accountBusy}
                  type="submit"
                >
                  <LogIn size={18} />
                  {accountBusy ? "Signing in…" : "Sign in"}
                </button>
                {hasFinancialData && (
                  <p className="account-warning">
                    This device contains records. Spenza will verify the account
                    ID first and will only sign in if these records belong to
                    that same account.
                  </p>
                )}
                <div className="account-actions">
                  <button
                    className="text-btn"
                    type="button"
                    onClick={() => setAccountMode("protect")}
                  >
                    {hasFinancialData
                      ? "Protect this account"
                      : "Create an account"}
                  </button>
                  <button
                    className="text-btn muted"
                    type="button"
                    disabled={accountBusy}
                    onClick={() => void sendPasswordReset()}
                  >
                    Forgot password?
                  </button>
                </div>
              </form>
            )}

            {!account.isAnonymous && (
              <form className="account-form" onSubmit={setPassword}>
                <div className="field">
                  <label htmlFor="account-password">
                    Set or change password
                  </label>
                  <input
                    id="account-password"
                    type="password"
                    value={accountPassword}
                    onChange={(event) => setAccountPassword(event.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    placeholder="At least 8 characters"
                    required
                  />
                </div>
                <button
                  className="primary-btn account-primary"
                  disabled={accountBusy}
                  type="submit"
                >
                  <KeyRound size={18} />
                  {accountBusy ? "Saving…" : "Save password"}
                </button>
                <button
                  className="text-btn account-link"
                  type="button"
                  disabled={accountBusy}
                  onClick={() => void sendPasswordReset()}
                >
                  Email me a password reset link
                </button>
                <button
                  className="small-btn account-signout"
                  type="button"
                  disabled={accountBusy}
                  onClick={() => void signOut()}
                >
                  Sign out on this device
                </button>
              </form>
            )}
          </div>
        </section>
        <section>
          <div className="section-head">
            <h2>General</h2>
          </div>
          <div className="settings-group">
            <div className="setting">
              <div>
                <strong>Currency</strong>
                <div className="muted">Amounts are stored in minor units</div>
              </div>
              <select
                aria-label="Currency"
                value={settings.currency}
                onChange={(event) =>
                  void update({ currency: event.target.value })
                }
              >
                <option>AED</option>
                <option>USD</option>
                <option>EUR</option>
                <option>GBP</option>
              </select>
            </div>
            <div className="setting">
              <div>
                <strong>Theme</strong>
                <div className="muted">Dark is the Spenza default</div>
              </div>
              <select
                aria-label="Theme"
                value={settings.theme}
                onChange={(event) =>
                  void update({
                    theme: event.target.value as AppSettings["theme"],
                  })
                }
              >
                <option value="dark">Dark</option>
                <option value="light">Light</option>
                <option value="system">System</option>
              </select>
            </div>
            <div className="setting">
              <div>
                <strong>Allow negative balance</strong>
                <div className="muted">
                  Permit spending beyond available funds
                </div>
              </div>
              <button
                className={`switch ${settings.allow_negative_balance ? "on" : ""}`}
                aria-label="Allow negative balance"
                aria-pressed={settings.allow_negative_balance}
                onClick={() =>
                  void update({
                    allow_negative_balance: !settings.allow_negative_balance,
                  })
                }
              >
                <span />
              </button>
            </div>
            <div className="setting">
              <div>
                <strong>Hide balance by default</strong>
                <div className="muted">Keep amounts private on open</div>
              </div>
              <button
                className={`switch ${settings.hide_balance_by_default ? "on" : ""}`}
                aria-label="Hide balance by default"
                aria-pressed={settings.hide_balance_by_default}
                onClick={() =>
                  void update({
                    hide_balance_by_default: !settings.hide_balance_by_default,
                  })
                }
              >
                <span />
              </button>
            </div>
          </div>
        </section>
        <section>
          <div className="section-head">
            <h2>Categories</h2>
            <button className="text-btn" onClick={() => void addCategory()}>
              Add
            </button>
          </div>
          <div className="card">
            <p className="muted" style={{ marginTop: 0 }}>
              {categories.length} active categories, including Spenza defaults.
            </p>
            <div className="toolbar" style={{ margin: 0 }}>
              {categories.slice(0, 8).map((item) => (
                <span className="pill" key={item.id}>
                  {item.name}
                </span>
              ))}
            </div>
          </div>
        </section>
        <section>
          <div className="section-head">
            <h2>Data</h2>
          </div>
          <div className="settings-group">
            <button className="setting" onClick={exportJson}>
              <span>
                <strong>Export full backup</strong>
                <div className="muted">
                  Settings, transactions, reserves and budgets
                </div>
              </span>
              <Download size={19} />
            </button>
            <button className="setting" onClick={exportCsv}>
              <span>
                <strong>Export transactions CSV</strong>
                <div className="muted">Works with Excel and Google Sheets</div>
              </span>
              <Download size={19} />
            </button>
            <label className="setting" style={{ cursor: "pointer" }}>
              <span>
                <strong>Import backup</strong>
                <div className="muted">
                  Validated before anything is written
                </div>
              </span>
              <FileUp size={19} />
              <input
                className="sr-only"
                type="file"
                accept="application/json"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void importJson(file);
                }}
              />
            </label>
          </div>
        </section>
        <section>
          <div className="section-head">
            <h2>App</h2>
          </div>
          <div className="settings-group">
            <div className="setting">
              <span>
                <strong>Private account</strong>
                <div className="muted">
                  {account.isAnonymous
                    ? "Private on this device · protection recommended"
                    : `Protected with ${account.email}`}
                </div>
              </span>
              <ShieldCheck className="income" size={20} />
            </div>
            <div className="setting">
              <span>
                <strong>Offline access</strong>
                <div className="muted">
                  Records stay on this device and upload when connected
                </div>
              </span>
              <CloudOff className="muted" size={20} />
            </div>
            <div className="setting">
              <span>
                <strong>Database</strong>
                <div className="muted">
                  {syncState === "offline"
                    ? "Offline · changes stay safely on this device"
                    : syncState === "syncing"
                      ? "Uploading saved changes…"
                      : syncState === "pending"
                        ? "Connected · some changes still need to sync"
                        : "Supabase connected · saved locally too"}
                </div>
              </span>
              <span
                className={
                  syncState === "online" ? "income" : "sync-indicator"
                }
              >
                ●
              </span>
            </div>
            <div className="setting">
              <span>
                <strong>Install Spenza</strong>
                <div className="muted">
                  In Safari, tap Share then Add to Home Screen
                </div>
              </span>
              <span className="eyebrow">v1.0.0</span>
            </div>
          </div>
        </section>
        <section>
          <div className="section-head">
            <h2 className="expense">Danger zone</h2>
          </div>
          <button className="danger-btn" onClick={() => void reset()}>
            <Trash2
              size={17}
              style={{ verticalAlign: "middle", marginRight: 8 }}
            />
            Reset all financial data
          </button>
        </section>
      </div>
    </section>
  );
}

function MonthPicker({
  value,
  onChange,
}: {
  value: Date;
  onChange: (value: Date) => void;
}) {
  const shift = (amount: number) =>
    onChange(new Date(value.getFullYear(), value.getMonth() + amount, 1));
  return (
    <div
      className="toolbar"
      style={{ justifyContent: "space-between", alignItems: "center" }}
    >
      <button
        className="icon-btn"
        aria-label="Previous month"
        onClick={() => shift(-1)}
      >
        <ChevronLeft size={19} />
      </button>
      <strong>{format(value, "MMMM yyyy")}</strong>
      <button
        className="icon-btn"
        aria-label="Next month"
        onClick={() => shift(1)}
      >
        <ChevronRight size={19} />
      </button>
    </div>
  );
}

function TransactionRow({
  item,
  settings,
  onClick,
}: {
  item: Transaction;
  settings: AppSettings;
  onClick: () => void;
}) {
  const date = parseISO(item.transaction_date);
  const dateLabel = isToday(date)
    ? "Today"
    : isYesterday(date)
      ? "Yesterday"
      : format(date, "d MMM");
  return (
    <button className="transaction" onClick={onClick}>
      <span className="tx-icon">{categoryIcon(item.category?.icon)}</span>
      <span className="tx-copy">
        <strong>
          {item.description ||
            item.category?.name ||
            (item.type === "income" ? "Money added" : "Expense")}
        </strong>
        <span>
          {item.category?.name} · {dateLabel}
        </span>
      </span>
      <span className={`tx-amount ${item.type === "income" ? "income" : ""}`}>
        {item.type === "income" ? "+" : "−"}
        {money(item.amount_minor, settings.currency, settings.locale)}
      </span>
    </button>
  );
}

function SheetFrame({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [onClose]);

  return (
    <div
      className="overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="sheet-handle" />
        <div className="section-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

function QuickSheet({
  onClose,
  onAction,
  onReserve,
}: {
  onClose: () => void;
  onAction: (type: TransactionType) => void;
  onReserve: () => void;
}) {
  return (
    <SheetFrame title="What would you like to do?" onClose={onClose}>
      <div className="quick-actions">
        <button
          className="quick-action primary"
          onClick={() => onAction("income")}
        >
          <ArrowDownLeft />
          <span>Add money</span>
        </button>
        <button className="quick-action" onClick={() => onAction("expense")}>
          <ArrowUpRight />
          <span>Add expense</span>
        </button>
        <button className="quick-action" onClick={onReserve}>
          <PiggyBank />
          <span>Reserve money</span>
        </button>
      </div>
    </SheetFrame>
  );
}

function TransactionSheet({
  type,
  categories,
  settings,
  balance,
  editing,
  onClose,
  onSaved,
}: {
  type: TransactionType;
  categories: Category[];
  settings: AppSettings;
  balance: number;
  editing: Transaction | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [amount, setAmount] = useState(
    editing ? String(editing.amount_minor / 100) : "",
  );
  const [categoryId, setCategoryId] = useState(
    editing?.category_id ?? categories[0]?.id ?? "",
  );
  const [description, setDescription] = useState(editing?.description ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [date, setDate] = useState(
    editing?.transaction_date ?? format(new Date(), "yyyy-MM-dd"),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const amountMinor = toMinor(amount);
    const result = transactionSchema.safeParse({
      type,
      amount_minor: amountMinor,
      category_id: categoryId,
      description: description || null,
      note: note || null,
      transaction_date: date,
    });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Check your details");
      return;
    }
    if (
      type === "expense" &&
      !settings.allow_negative_balance &&
      amountMinor > balance &&
      !editing
    ) {
      setError("This expense is higher than your available balance.");
      return;
    }
    setSaving(true);
    const supabase = getSupabase()!;
    const session = await supabase.auth.getSession();
    const userId = session.data.session?.user.id;
    if (!userId) {
      setSaving(false);
      setError("Spenza could not access your private account.");
      return;
    }
    const now = new Date().toISOString();
    const mutationResult = await commitMutation(supabase, {
      userId,
      table: "transactions",
      operation: editing ? "update" : "insert",
      payload: editing
        ? result.data
        : {
            ...result.data,
            id: crypto.randomUUID(),
            user_id: userId,
            created_at: now,
            updated_at: now,
          },
      filters: editing ? { id: editing.id } : undefined,
    });
    setSaving(false);
    if (mutationResult.error) setError(mutationResult.error.message);
    else {
      toast.success(
        mutationResult.queued
          ? "Saved offline · waiting to sync"
          : editing
            ? "Transaction updated"
            : type === "income"
              ? "Money added"
              : "Expense saved",
      );
      await onSaved();
      onClose();
    }
  };
  return (
    <SheetFrame
      title={
        editing
          ? "Edit transaction"
          : type === "income"
            ? "Add money"
            : "Add expense"
      }
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <label className="sr-only" htmlFor="amount">
          Amount
        </label>
        <input
          id="amount"
          className="amount-input"
          inputMode="decimal"
          autoFocus
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value.replace(/[^0-9.,]/g, ""));
            setError("");
          }}
          placeholder="0.00"
        />
        <div className="muted" style={{ marginTop: 8 }}>
          {money(toMinor(amount), settings.currency, settings.locale)}
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="category">
              {type === "income" ? "Source" : "Category"}
            </label>
            <select
              id="category"
              required
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              {categories.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="description">Description (optional)</label>
            <input
              id="description"
              maxLength={120}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={type === "income" ? "July salary" : "Lunch"}
            />
          </div>
          <div className="field">
            <label htmlFor="date">Date</label>
            <input
              id="date"
              type="date"
              required
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="note">Note (optional)</label>
            <textarea
              id="note"
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <button className="primary-btn" disabled={saving || !categoryId}>
            {saving
              ? "Saving…"
              : editing
                ? "Save changes"
                : type === "income"
                  ? "Add money"
                  : "Save expense"}
          </button>
        </div>
      </form>
    </SheetFrame>
  );
}

function ReserveSheet({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = reserveSchema.safeParse({
      amount_minor: toMinor(amount),
      title,
      due_date: dueDate || null,
      note: note || null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check your details");
      return;
    }
    const supabase = getSupabase()!;
    const session = await supabase.auth.getSession();
    const userId = session.data.session?.user.id;
    if (!userId) {
      setError("Spenza could not access your private account.");
      return;
    }
    const now = new Date().toISOString();
    const mutationResult = await commitMutation(supabase, {
      userId,
      table: "reserves",
      operation: "insert",
      payload: {
        ...parsed.data,
        id: crypto.randomUUID(),
        user_id: userId,
        status: "active",
        created_at: now,
        updated_at: now,
      },
    });
    if (mutationResult.error) setError(mutationResult.error.message);
    else {
      toast.success(
        mutationResult.queued
          ? "Reserve saved offline · waiting to sync"
          : "Money reserved",
      );
      await onSaved();
      onClose();
    }
  };
  return (
    <SheetFrame title="Reserve money" onClose={onClose}>
      <form onSubmit={submit}>
        <input
          className="amount-input"
          aria-label="Amount"
          inputMode="decimal"
          autoFocus
          value={amount}
          onChange={(event) =>
            setAmount(event.target.value.replace(/[^0-9.,]/g, ""))
          }
          placeholder="0.00"
        />
        <div className="form-grid">
          <div className="field">
            <label htmlFor="reserve-title">What is it for?</label>
            <input
              id="reserve-title"
              required
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Rent, trip, annual bill…"
            />
          </div>
          <div className="field">
            <label htmlFor="due-date">Due date (optional)</label>
            <input
              id="due-date"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="reserve-note">Note (optional)</label>
            <textarea
              id="reserve-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          {error && <div className="form-error">{error}</div>}
          <button className="primary-btn">Reserve money</button>
        </div>
      </form>
    </SheetFrame>
  );
}

function BudgetSheet({
  month,
  categories,
  existing,
  onClose,
  onSaved,
}: {
  month: string;
  categories: Category[];
  existing: Budget[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const available = categories.filter(
    (category) =>
      !existing.some((budget) => budget.category_id === category.id),
  );
  const [categoryId, setCategoryId] = useState(available[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!categoryId || toMinor(amount) <= 0) {
      setError("Choose a category and enter a valid amount.");
      return;
    }
    const supabase = getSupabase()!;
    const session = await supabase.auth.getSession();
    const userId = session.data.session?.user.id;
    if (!userId) {
      setError("Spenza could not access your private account.");
      return;
    }
    const now = new Date().toISOString();
    const mutationResult = await commitMutation(supabase, {
      userId,
      table: "budgets",
      operation: "insert",
      payload: {
        id: crypto.randomUUID(),
        user_id: userId,
        category_id: categoryId,
        amount_minor: toMinor(amount),
        month,
        created_at: now,
        updated_at: now,
      },
    });
    if (mutationResult.error) setError(mutationResult.error.message);
    else {
      toast.success(
        mutationResult.queued
          ? "Budget saved offline · waiting to sync"
          : "Budget added",
      );
      await onSaved();
      onClose();
    }
  };
  return (
    <SheetFrame title="Add category budget" onClose={onClose}>
      {available.length ? (
        <form onSubmit={submit}>
          <input
            className="amount-input"
            aria-label="Budget amount"
            inputMode="decimal"
            autoFocus
            value={amount}
            onChange={(event) =>
              setAmount(event.target.value.replace(/[^0-9.,]/g, ""))
            }
            placeholder="0.00"
          />
          <div className="form-grid">
            <div className="field">
              <label htmlFor="budget-category">Category</label>
              <select
                id="budget-category"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                {available.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            {error && <div className="form-error">{error}</div>}
            <button className="primary-btn">Add budget</button>
          </div>
        </form>
      ) : (
        <div className="empty">
          <strong>Every category has a budget</strong>You can edit existing
          budgets from the category list.
        </div>
      )}
    </SheetFrame>
  );
}

function TransactionDetail({
  item,
  categories,
  settings,
  onClose,
  onEdit,
  onChanged,
}: {
  item: Transaction;
  categories: Category[];
  settings: AppSettings;
  onClose: () => void;
  onEdit: () => void;
  onChanged: () => Promise<void>;
}) {
  const supabase = getSupabase()!;
  const remove = async () => {
    if (!window.confirm("Delete this transaction?")) return;
    const result = await commitMutation(supabase, {
      userId: item.user_id,
      table: "transactions",
      operation: "delete",
      filters: { id: item.id },
    });
    if (result.error) toast.error(result.error.message);
    else {
      toast.success(
        result.queued
          ? "Deletion saved offline · waiting to sync"
          : "Transaction deleted",
      );
      await onChanged();
      onClose();
    }
  };
  const duplicate = async () => {
    const { id, category, created_at, updated_at, ...copy } = item;
    void id;
    void category;
    void created_at;
    void updated_at;
    const now = new Date().toISOString();
    const result = await commitMutation(supabase, {
      userId: item.user_id,
      table: "transactions",
      operation: "insert",
      payload: {
        ...copy,
        id: crypto.randomUUID(),
        transaction_date: format(new Date(), "yyyy-MM-dd"),
        created_at: now,
        updated_at: now,
      },
    });
    if (result.error) toast.error(result.error.message);
    else {
      toast.success(
        result.queued
          ? "Copy saved offline · waiting to sync"
          : "Transaction duplicated",
      );
      await onChanged();
      onClose();
    }
  };
  const convert = async () => {
    const next = item.type === "income" ? "expense" : "income";
    const matching = categories.find((category) => category.type === next);
    if (!matching) {
      toast.error("No matching category available");
      return;
    }
    const result = await commitMutation(supabase, {
      userId: item.user_id,
      table: "transactions",
      operation: "update",
      payload: { type: next, category_id: matching.id },
      filters: { id: item.id },
    });
    if (result.error) toast.error(result.error.message);
    else {
      toast.success(
        result.queued
          ? "Conversion saved offline · waiting to sync"
          : `Converted to ${next}`,
      );
      await onChanged();
      onClose();
    }
  };
  return (
    <SheetFrame title="Transaction details" onClose={onClose}>
      <div style={{ textAlign: "center", padding: "8px 0 24px" }}>
        <span className="eyebrow">{item.type}</span>
        <div
          className={`balance ${item.type === "income" ? "income" : "expense"}`}
          style={{ fontSize: 42 }}
        >
          {item.type === "income" ? "+" : "−"}
          {money(item.amount_minor, settings.currency, settings.locale)}
        </div>
        <strong>{item.description || item.category?.name}</strong>
        <p className="muted">
          {item.category?.name} ·{" "}
          {format(parseISO(item.transaction_date), "d MMMM yyyy")}
        </p>
        {item.note && <p>{item.note}</p>}
      </div>
      <div className="quick-actions">
        <button className="quick-action" onClick={onEdit}>
          <Pencil />
          <span>Edit</span>
        </button>
        <button className="quick-action" onClick={() => void duplicate()}>
          <Copy />
          <span>Duplicate</span>
        </button>
        <button className="quick-action" onClick={() => void convert()}>
          <MoreHorizontal />
          <span>Convert</span>
        </button>
      </div>
      <button
        className="danger-btn"
        style={{ width: "100%", marginTop: 14 }}
        onClick={() => void remove()}
      >
        <Trash2 size={17} style={{ verticalAlign: "middle", marginRight: 8 }} />
        Delete transaction
      </button>
    </SheetFrame>
  );
}
