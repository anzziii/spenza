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
  Copy,
  Download,
  Eye,
  EyeOff,
  FileUp,
  Home,
  LogOut,
  MoreHorizontal,
  Pencil,
  PiggyBank,
  Plus,
  ReceiptText,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Utensils,
  WalletCards,
  X,
} from "lucide-react";
import { format, isToday, isYesterday, parseISO, startOfMonth } from "date-fns";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Toaster, toast } from "sonner";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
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
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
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
      priority
    />
  );
}

export default function SpenzaApp() {
  const supabase = getSupabase();
  const [loading, setLoading] = useState(isSupabaseConfigured());
  const [sessionUser, setSessionUser] = useState<{
    id: string;
    email?: string;
  } | null>(null);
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

  const loadData = useCallback(async () => {
    if (!supabase) return;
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
      toast.error("Couldn’t sync your money", {
        description: failed.error.message,
      });
      return;
    }
    setTransactions((txResult.data ?? []) as Transaction[]);
    setCategories((categoryResult.data ?? []) as Category[]);
    setReserves((reserveResult.data ?? []) as Reserve[]);
    setBudgets((budgetResult.data ?? []) as Budget[]);
    if (settingsResult.data) {
      const next = settingsResult.data as AppSettings;
      setAppSettings(next);
      setBalanceVisible(!next.hide_balance_by_default);
    }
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
          toast.error("That sign-in link could not be verified");
      } else {
        const result = await supabase.auth.getSession();
        session = result.data.session;
      }

      const user = session?.user;
      setSessionUser(user ? { id: user.id, email: user.email } : null);
      setLoading(false);
      if (user) void loadData();
    };
    void bootstrapSession();
    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event: AuthChangeEvent, session: Session | null) => {
        const user = session?.user;
        setSessionUser(user ? { id: user.id, email: user.email } : null);
        if (user) setTimeout(() => void loadData(), 0);
      },
    );
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then(async (registrations) => {
          const legacyWorker =
            registrations.some((registration) =>
              registration.active?.scriptURL.endsWith("/sw.js"),
            ) && sessionStorage.getItem("spenza-sw-v2") !== "ready";
          if (legacyWorker) {
            await Promise.all(
              registrations.map((registration) => registration.unregister()),
            );
            sessionStorage.setItem("spenza-sw-v2", "ready");
            window.location.reload();
            return;
          }
          await navigator.serviceWorker.register("/sw.js", {
            scope: "/",
            updateViaCache: "none",
          });
        })
        .catch(() => undefined);
    }
    return () => listener.subscription.unsubscribe();
  }, [supabase, loadData]);

  useEffect(() => {
    const theme =
      appSettings.theme === "system"
        ? window.matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : appSettings.theme;
    document.documentElement.dataset.theme = theme;
  }, [appSettings.theme]);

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
  if (!sessionUser) return <SignIn />;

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
          <button
            className="avatar"
            aria-label="Open settings"
            onClick={() => setTab("settings")}
          >
            {sessionUser.email?.slice(0, 1).toUpperCase() ?? "S"}
          </button>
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
            userEmail={sessionUser.email}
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

function SignIn() {
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [sending, setSending] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSending(true);
    const supabase = getSupabase();
    const { error } = otp.trim()
      ? await supabase!.auth.verifyOtp({
          email,
          token: otp.trim(),
          type: "email",
        })
      : await supabase!.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: window.location.origin },
        });
    setSending(false);
    if (error)
      toast.error(
        otp.trim()
          ? "That code could not be verified"
          : "Couldn’t send your sign-in link",
        {
          description: error.message,
        },
      );
    else if (otp.trim()) toast.success("Welcome to Spenza");
    else
      toast.success("Check your email", {
        description: "Open the secure link or enter the code from your email.",
      });
  };
  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit}>
        <Logo theme="dark" />
        <span className="eyebrow">Private by default</span>
        <h1>
          Your money.
          <br />
          Clear and calm.
        </h1>
        <p>Sign in with a one-time link. No password to remember.</p>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
            />
          </div>
          <div className="field">
            <label htmlFor="otp">Email code (optional)</label>
            <input
              id="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={otp}
              onChange={(event) =>
                setOtp(event.target.value.replace(/\D/g, "").slice(0, 8))
              }
              placeholder="Enter the 8-digit code"
            />
          </div>
          <button className="primary-btn" disabled={sending}>
            {sending
              ? otp
                ? "Verifying…"
                : "Sending…"
              : otp
                ? "Verify code"
                : "Send magic link"}
          </button>
        </div>
        <Toaster theme="dark" position="top-center" richColors />
      </form>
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
    const { error } = await supabase!
      .from("reserves")
      .update({ status })
      .eq("id", item.id);
    if (error) toast.error(error.message);
    else {
      toast.success(
        status === "paid" ? "Reserve marked paid" : "Money released",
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
  userEmail,
  settings,
  setSettings,
  categories,
  transactions,
  reserves,
  budgets,
  onRefresh,
}: {
  userEmail?: string;
  settings: AppSettings;
  setSettings: (value: AppSettings) => void;
  categories: Category[];
  transactions: Transaction[];
  reserves: Reserve[];
  budgets: Budget[];
  onRefresh: () => Promise<void>;
}) {
  const supabase = getSupabase();
  const update = async (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    const { error } = await supabase!
      .from("app_settings")
      .update(patch)
      .eq("user_id", settings.user_id);
    if (error) toast.error("Setting not saved", { description: error.message });
    else toast.success("Setting saved");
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
      const txRows = parsed.transactions.map((entry) => {
        const { id, ...item } = entry;
        void id;
        return { ...item, user_id: userId };
      });
      const reserveRows = parsed.reserves.map((entry) => {
        const { id, ...item } = entry;
        void id;
        return { ...item, user_id: userId };
      });
      const budgetRows = parsed.budgets.map((item) => ({
        ...item,
        user_id: userId,
      }));
      const results = await Promise.all([
        txRows.length
          ? supabase!.from("transactions").insert(txRows)
          : Promise.resolve({ error: null }),
        reserveRows.length
          ? supabase!.from("reserves").insert(reserveRows)
          : Promise.resolve({ error: null }),
        budgetRows.length
          ? supabase!
              .from("budgets")
              .upsert(budgetRows, { onConflict: "user_id,category_id,month" })
          : Promise.resolve({ error: null }),
      ]);
      const failed = results.find((item) => item.error);
      if (failed?.error) throw failed.error;
      toast.success("Backup imported");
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
    const results = await Promise.all([
      supabase!.from("transactions").delete().eq("user_id", settings.user_id),
      supabase!.from("reserves").delete().eq("user_id", settings.user_id),
      supabase!.from("budgets").delete().eq("user_id", settings.user_id),
    ]);
    const failed = results.find((item) => item.error);
    if (failed?.error) toast.error(failed.error.message);
    else {
      toast.success("All financial records reset");
      await onRefresh();
    }
  };
  const addCategory = async () => {
    const name = window.prompt("New expense category name");
    if (!name?.trim()) return;
    const { error } = await supabase!.from("categories").insert({
      user_id: settings.user_id,
      name: name.trim(),
      type: "expense",
      icon: "circle-dollar-sign",
      sort_order: 999,
    });
    if (error) toast.error(error.message);
    else {
      toast.success("Category added");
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
            <h2>General</h2>
          </div>
          <div className="settings-group">
            <div className="setting">
              <div>
                <strong>Currency</strong>
                <div className="muted">Amounts are stored in minor units</div>
              </div>
              <select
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
                <strong>Signed in</strong>
                <div className="muted">{userEmail}</div>
              </span>
              <ShieldCheck className="income" size={20} />
            </div>
            <div className="setting">
              <span>
                <strong>Database</strong>
                <div className="muted">
                  Supabase connected · synced just now
                </div>
              </span>
              <span className="income">●</span>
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
            <button
              className="setting"
              onClick={() => void supabase!.auth.signOut()}
            >
              <span>
                <strong>Sign out</strong>
                <div className="muted">Your data stays safely synced</div>
              </span>
              <LogOut size={19} />
            </button>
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
    const { data: userData } = await supabase.auth.getUser();
    const query = editing
      ? supabase.from("transactions").update(result.data).eq("id", editing.id)
      : supabase
          .from("transactions")
          .insert({ ...result.data, user_id: userData.user!.id });
    const { error: saveError } = await query;
    setSaving(false);
    if (saveError) setError(saveError.message);
    else {
      toast.success(
        editing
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
    const { data } = await supabase.auth.getUser();
    const { error: saveError } = await supabase
      .from("reserves")
      .insert({ ...parsed.data, user_id: data.user!.id });
    if (saveError) setError(saveError.message);
    else {
      toast.success("Money reserved");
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
    const { data } = await supabase.auth.getUser();
    const { error: saveError } = await supabase.from("budgets").insert({
      user_id: data.user!.id,
      category_id: categoryId,
      amount_minor: toMinor(amount),
      month,
    });
    if (saveError) setError(saveError.message);
    else {
      toast.success("Budget added");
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
  settings,
  onClose,
  onEdit,
  onChanged,
}: {
  item: Transaction;
  settings: AppSettings;
  onClose: () => void;
  onEdit: () => void;
  onChanged: () => Promise<void>;
}) {
  const supabase = getSupabase()!;
  const remove = async () => {
    if (!window.confirm("Delete this transaction?")) return;
    const { error } = await supabase
      .from("transactions")
      .delete()
      .eq("id", item.id);
    if (error) toast.error(error.message);
    else {
      toast.success("Transaction deleted");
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
    const { error } = await supabase
      .from("transactions")
      .insert({ ...copy, transaction_date: format(new Date(), "yyyy-MM-dd") });
    if (error) toast.error(error.message);
    else {
      toast.success("Transaction duplicated");
      await onChanged();
      onClose();
    }
  };
  const convert = async () => {
    const next = item.type === "income" ? "expense" : "income";
    const matching = await supabase
      .from("categories")
      .select("id")
      .eq("type", next)
      .limit(1)
      .single();
    if (matching.error) {
      toast.error("No matching category available");
      return;
    }
    const { error } = await supabase
      .from("transactions")
      .update({ type: next, category_id: matching.data.id })
      .eq("id", item.id);
    if (error) toast.error(error.message);
    else {
      toast.success(`Converted to ${next}`);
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
