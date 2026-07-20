create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 50),
  type text not null check (type in ('income', 'expense')),
  icon text not null default 'circle',
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique nulls not distinct (user_id, type, name)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('income', 'expense')),
  amount_minor bigint not null check (amount_minor > 0),
  category_id uuid not null references public.categories(id),
  description text check (char_length(description) <= 120),
  note text check (char_length(note) <= 500),
  transaction_date date not null default current_date,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.reserves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_minor bigint not null check (amount_minor > 0),
  title text not null check (char_length(title) between 1 and 100),
  note text check (char_length(note) <= 500),
  due_date date,
  status text not null default 'active' check (status in ('active', 'paid', 'released')),
  paid_transaction_id uuid references public.transactions(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid not null references public.categories(id),
  amount_minor bigint not null check (amount_minor > 0),
  month date not null check (month = date_trunc('month', month)::date),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, category_id, month)
);

create table public.app_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  currency text not null default 'AED',
  locale text not null default 'en-AE',
  timezone text not null default 'Asia/Dubai',
  theme text not null default 'dark' check (theme in ('light', 'dark', 'system')),
  allow_negative_balance boolean not null default false,
  hide_balance_by_default boolean not null default false,
  first_day_of_week smallint not null default 1 check (first_day_of_week between 0 and 6),
  default_transaction_date text not null default 'today' check (default_transaction_date in ('today', 'last_used')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index transactions_user_date_idx on public.transactions(user_id, transaction_date desc);
create index transactions_user_type_idx on public.transactions(user_id, type);
create index reserves_user_status_idx on public.reserves(user_id, status);
create index budgets_user_month_idx on public.budgets(user_id, month);
create index categories_user_type_idx on public.categories(user_id, type, sort_order);

create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger categories_updated_at before update on public.categories for each row execute function public.set_updated_at();
create trigger transactions_updated_at before update on public.transactions for each row execute function public.set_updated_at();
create trigger reserves_updated_at before update on public.reserves for each row execute function public.set_updated_at();
create trigger budgets_updated_at before update on public.budgets for each row execute function public.set_updated_at();
create trigger app_settings_updated_at before update on public.app_settings for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name) values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  insert into public.app_settings (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

insert into public.categories (name, type, icon, sort_order) values
  ('Food', 'expense', 'utensils', 10), ('Groceries', 'expense', 'shopping-basket', 20),
  ('Transport', 'expense', 'car', 30), ('Shopping', 'expense', 'shopping-bag', 40),
  ('Bills', 'expense', 'receipt-text', 50), ('Rent', 'expense', 'house', 60),
  ('Entertainment', 'expense', 'popcorn', 70), ('Health', 'expense', 'heart-pulse', 80),
  ('Subscription', 'expense', 'repeat-2', 90), ('Travel', 'expense', 'plane', 100),
  ('Business', 'expense', 'briefcase-business', 110), ('Other', 'expense', 'circle-ellipsis', 120),
  ('Salary', 'income', 'wallet-cards', 10), ('Freelance', 'income', 'laptop', 20),
  ('Business', 'income', 'briefcase-business', 30), ('Refund', 'income', 'rotate-ccw', 40),
  ('Cash deposit', 'income', 'banknote-arrow-up', 50), ('Gift', 'income', 'gift', 60),
  ('Other income', 'income', 'circle-plus', 70);

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.reserves enable row level security;
alter table public.budgets enable row level security;
alter table public.app_settings enable row level security;

create policy "Users manage own profile" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "Users read default and own categories" on public.categories for select using (user_id is null or auth.uid() = user_id);
create policy "Users create own categories" on public.categories for insert with check (auth.uid() = user_id);
create policy "Users update own categories" on public.categories for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users delete own categories" on public.categories for delete using (auth.uid() = user_id);
create policy "Users manage own transactions" on public.transactions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own reserves" on public.reserves for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own budgets" on public.budgets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own settings" on public.app_settings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
