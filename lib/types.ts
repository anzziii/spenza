export type TransactionType = "income" | "expense";
export type ReserveStatus = "active" | "paid" | "released";

export interface Category {
  id: string;
  user_id: string | null;
  name: string;
  type: TransactionType;
  icon: string;
  sort_order: number;
  active: boolean;
}

export interface Transaction {
  id: string;
  user_id: string;
  type: TransactionType;
  amount_minor: number;
  category_id: string;
  description: string | null;
  note: string | null;
  transaction_date: string;
  created_at: string;
  updated_at: string;
  category?: Pick<Category, "name" | "icon"> | null;
}

export interface Reserve {
  id: string;
  user_id: string;
  amount_minor: number;
  title: string;
  note: string | null;
  due_date: string | null;
  status: ReserveStatus;
  created_at: string;
  updated_at: string;
}

export interface Budget {
  id: string;
  user_id: string;
  category_id: string;
  amount_minor: number;
  month: string;
  created_at: string;
  updated_at: string;
  category?: Pick<Category, "name" | "icon"> | null;
}

export interface AppSettings {
  user_id: string;
  currency: string;
  locale: string;
  timezone: string;
  theme: "light" | "dark" | "system";
  allow_negative_balance: boolean;
  hide_balance_by_default: boolean;
  first_day_of_week: number;
  default_transaction_date: "today" | "last_used";
}
