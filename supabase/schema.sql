-- LSX accounts, trading and leaderboard.
-- Paste this whole file into Supabase > SQL Editor > New query, and run it once.
-- It is safe to re-run: every object is created with "if not exists" or "or replace".
--
-- How it works
--   * Sign-in is Google, through Supabase Auth. A profile with starting cash is made on first sign-in.
--   * Prices come from the live site: sync_prices() reads https://gialloratiinvest.com/data.js
--     every 10 minutes, so Lucas's build.py needs no changes.
--   * Orders do not fill instantly. A pending order fills at the first of:
--       - the next price change for that ticker, or
--       - the next market open (9:30 AM Eastern, Mon-Fri).
--     That stops anyone who hears about a grade early from trading on it at the old price.
--   * Players can Buy, Sell, Short and Cover. See the short selling rules above place_order.
--   * The browser can only call place_order, cancel_order, set_display_name and leaderboard.
--     Cash and holdings change only inside these functions, so editing the page's JavaScript
--     cannot add money.

create extension if not exists http with schema extensions;
create extension if not exists pg_cron;

-- ---------------------------------------------------------------- settings

create table if not exists public.settings (
  id boolean primary key default true check (id),
  starting_cash numeric(14,2) not null default 10000,
  data_url text not null default 'https://gialloratiinvest.com/data.js',
  last_sync timestamptz,
  last_sync_error text
);
insert into public.settings default values on conflict do nothing;

-- ---------------------------------------------------------------- tables

create table if not exists public.prices (
  symbol text primary key,                -- '$SCI'
  name text not null,
  price numeric(14,2) not null check (price > 0),
  price_date date not null,
  version int not null default 1,         -- goes up each time the price or date changes
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 24),
  cash numeric(14,2) not null check (cash >= 0),
  start_cash numeric(14,2) not null,
  created_at timestamptz not null default now()
);

create table if not exists public.holdings (
  user_id uuid not null references public.profiles on delete cascade,
  symbol text not null references public.prices,
  shares numeric(14,4) not null check (shares <> 0),  -- negative = short position
  cost_basis numeric(14,2) not null,      -- total paid for the shares still held (negative for a short)
  primary key (user_id, symbol)
);

create table if not exists public.orders (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles on delete cascade,
  symbol text not null references public.prices,
  side text not null check (side in ('buy', 'sell', 'short', 'cover')),
  shares numeric(14,4) not null check (shares > 0 and shares <= 100000),
  status text not null default 'pending' check (status in ('pending', 'filled', 'cancelled', 'rejected')),
  placed_at timestamptz not null default now(),
  placed_price numeric(14,2) not null,
  placed_version int not null,
  filled_shares numeric(14,4),
  fill_price numeric(14,2),
  filled_at timestamptz,
  note text
);
-- Fractional shares (up to 4 decimal places). These upgrade tables made by older versions of
-- this file and do nothing on new ones.
alter table public.holdings alter column shares type numeric(14,4);
alter table public.orders alter column shares type numeric(14,4);
alter table public.orders alter column filled_shares type numeric(14,4);
alter table public.orders drop constraint if exists orders_shares_check;
alter table public.orders add constraint orders_shares_check check (shares > 0 and shares <= 100000);
-- Google profile photo, shown on the leaderboard.
alter table public.profiles add column if not exists avatar_url text;

-- ---------------------------------------------------------------- short selling
-- Holdings can now be negative: shares < 0 is a short position. cost_basis is then negative too
-- (minus the cash received when the short was opened), so shares * price - cost_basis is the profit.
alter table public.holdings drop constraint if exists holdings_shares_check;
alter table public.holdings add constraint holdings_shares_check check (shares <> 0);
alter table public.orders drop constraint if exists orders_side_check;
alter table public.orders add constraint orders_side_check check (side in ('buy', 'sell', 'short', 'cover'));

-- What the player owes on all open shorts at current prices.
create or replace function public.short_value(p_uid uuid) returns numeric
language sql stable set search_path = public as $$
  select coalesce(sum(-h.shares * pr.price), 0)
    from holdings h join prices pr using (symbol)
   where h.user_id = p_uid and h.shares < 0;
$$;

create index if not exists orders_pending on public.orders (symbol) where status = 'pending';
create index if not exists orders_user on public.orders (user_id, placed_at desc);
create index if not exists orders_filled on public.orders (filled_at desc) where status = 'filled';

-- ---------------------------------------------------------------- row-level security
-- Everyone may read prices. Signed-in players may read every profile, holding and filled
-- order (it is a social game), plus their own pending orders. Nobody may write directly.

alter table public.settings enable row level security;
alter table public.prices   enable row level security;
alter table public.profiles enable row level security;
alter table public.holdings enable row level security;
alter table public.orders   enable row level security;

drop policy if exists "prices readable" on public.prices;
create policy "prices readable" on public.prices for select to anon, authenticated using (true);

drop policy if exists "profiles readable" on public.profiles;
create policy "profiles readable" on public.profiles for select to authenticated using (true);

drop policy if exists "holdings readable" on public.holdings;
create policy "holdings readable" on public.holdings for select to authenticated using (true);

drop policy if exists "orders readable" on public.orders;
create policy "orders readable" on public.orders for select to authenticated
  using (user_id = auth.uid() or status = 'filled');

-- ---------------------------------------------------------------- new player

-- First name and last initial, never the email address.
create or replace function public.name_from_meta(meta jsonb) returns text
language plpgsql immutable as $$
declare
  full_name text := trim(coalesce(meta ->> 'full_name', meta ->> 'name', ''));
  first text := split_part(full_name, ' ', 1);
  last text := nullif(regexp_replace(full_name, '^.*\s', ''), full_name);
begin
  return left(coalesce(nullif(first, ''), 'Player') || coalesce(' ' || left(last, 1) || '.', ''), 24);
end $$;

-- The Google profile photo. Only Google's photo host is accepted, because players can edit
-- their own sign-in metadata and the leaderboard should not load images from anywhere else.
create or replace function public.avatar_from_meta(meta jsonb) returns text
language sql immutable as $$
  select u from (select coalesce(meta ->> 'avatar_url', meta ->> 'picture') u) x
   where u ~ '^https://[a-z0-9-]+\.googleusercontent\.com/[^"''<>\s]*$' and length(u) <= 500;
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare start numeric := (select starting_cash from settings);
begin
  insert into profiles (id, display_name, cash, start_cash, avatar_url)
  values (new.id, name_from_meta(new.raw_user_meta_data), start, start, avatar_from_meta(new.raw_user_meta_data))
  on conflict (id) do nothing;
  return new;
end $$;

-- Google sends the current photo on every sign-in; keep the profile's copy up to date.
create or replace function public.handle_user_updated() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update profiles set avatar_url = avatar_from_meta(new.raw_user_meta_data)
   where id = new.id and avatar_url is distinct from avatar_from_meta(new.raw_user_meta_data);
  return new;
end $$;

-- Gets the signed-in player's profile, creating a fresh one if it is missing
-- (for example after the row was deleted in the table editor).
create or replace function public.ensure_profile() returns public.profiles
language plpgsql security definer set search_path = public as $$
declare
  p profiles;
  meta jsonb;
  start numeric := (select starting_cash from settings);
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into p from profiles where id = auth.uid();
  if found then return p; end if;
  select raw_user_meta_data into meta from auth.users where id = auth.uid();
  if not found then raise exception 'This sign-in no longer exists. Sign in again.'; end if;
  insert into profiles (id, display_name, cash, start_cash, avatar_url)
  values (auth.uid(), name_from_meta(meta), start, start, avatar_from_meta(meta))
  on conflict (id) do nothing;
  select * into p from profiles where id = auth.uid();
  return p;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated after update of raw_user_meta_data on auth.users
  for each row execute function public.handle_user_updated();

-- Fill in photos for players who joined before photos were added.
update public.profiles p set avatar_url = public.avatar_from_meta(u.raw_user_meta_data)
  from auth.users u where u.id = p.id and p.avatar_url is null and public.avatar_from_meta(u.raw_user_meta_data) is not null;

-- ---------------------------------------------------------------- player actions

drop function if exists public.place_order(text, text, int);
-- Short selling rules (all enforced here and again at fill time):
--   * Short: sell shares you do not own. The cash is credited, but locked as collateral:
--     cash must stay at or above 150% of the value of all your shorts (priced at the latest price).
--   * Buy: cash that backs your shorts cannot be spent.
--   * Cover: buy the shares back to close a short. Profit if the price fell, loss if it rose.
--   * Margin call: if cash drops under 125% of your shorts' value, they are covered for you.
create or replace function public.place_order(p_symbol text, p_side text, p_shares numeric) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  px prices;
  cash_now numeric;
  reserved numeric;
  free_cash numeric;
  held numeric;
  pending numeric;
  o orders;
begin
  if uid is null then raise exception 'Sign in to trade.'; end if;
  if p_side not in ('buy', 'sell', 'short', 'cover') then raise exception 'Choose Buy, Sell, Short or Cover.'; end if;
  if p_shares is null or p_shares <= 0 or p_shares > 100000 or p_shares <> round(p_shares, 4) then
    raise exception 'Enter more than 0 shares, with up to 4 decimal places.';
  end if;

  select * into px from prices where symbol = p_symbol;
  if not found then raise exception 'Unknown ticker %.', p_symbol; end if;

  select cash into cash_now from profiles where id = uid for update;
  if not found then raise exception 'No account found. Sign out and sign in again.'; end if;

  if (select count(*) from orders where user_id = uid and status = 'pending') >= 25 then
    raise exception 'You already have 25 open orders. Cancel some first.';
  end if;

  select shares into held from holdings where user_id = uid and symbol = p_symbol;
  held := coalesce(held, 0);

  -- Cash that is not locked behind shorts, minus open buy and short orders.
  select coalesce(sum(case side when 'buy' then shares * placed_price else shares * placed_price * 0.5 end), 0) into reserved
    from orders where user_id = uid and status = 'pending' and side in ('buy', 'short');
  free_cash := cash_now - 1.5 * short_value(uid) - reserved;

  if p_side = 'buy' then
    if held < 0 then raise exception 'You are short %. Use Cover to close it.', p_symbol; end if;
    if p_shares * px.price > free_cash then
      raise exception 'Not enough buying power. You have $% available.',
        to_char(greatest(free_cash, 0), 'FM999,999,990.00');
    end if;
  elsif p_side = 'sell' then
    if held < 0 then raise exception 'You are short %. Use Cover to close it.', p_symbol; end if;
    select coalesce(sum(shares), 0) into pending
      from orders where user_id = uid and status = 'pending' and side = 'sell' and symbol = p_symbol;
    if p_shares > held - pending then
      raise exception 'You can sell at most % shares of %.', trim_scale(greatest(held - pending, 0)), p_symbol;
    end if;
  elsif p_side = 'short' then
    if held > 0 then raise exception 'You own %. Sell it before shorting.', p_symbol; end if;
    -- The 50% on top of the cash you receive has to come from your free cash.
    if p_shares * px.price * 0.5 > free_cash then
      raise exception 'Not enough margin. You can short at most % shares of % right now.',
        trim_scale(trunc(greatest(free_cash, 0) * 2 / px.price, 4)), p_symbol;
    end if;
  else
    if held >= 0 then raise exception 'You have no short position in %.', p_symbol; end if;
    select coalesce(sum(shares), 0) into pending
      from orders where user_id = uid and status = 'pending' and side = 'cover' and symbol = p_symbol;
    if p_shares > -held - pending then
      raise exception 'You can cover at most % shares of %.', trim_scale(greatest(-held - pending, 0)), p_symbol;
    end if;
  end if;

  insert into orders (user_id, symbol, side, shares, placed_price, placed_version)
  values (uid, p_symbol, p_side, p_shares, px.price, px.version)
  returning * into o;
  return o;
end $$;

create or replace function public.cancel_order(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update orders set status = 'cancelled', filled_at = now()
   where id = p_id and user_id = auth.uid() and status = 'pending';
  if not found then raise exception 'That order is no longer open.'; end if;
end $$;

create or replace function public.set_display_name(p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare n text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if char_length(n) < 1 or char_length(n) > 24 then raise exception 'Names are 1 to 24 characters.'; end if;
  update profiles set display_name = n where id = auth.uid();
end $$;

-- Public leaderboard: names, photos and totals only. Shorts count against the total.
-- invested is the net value of all positions (longs minus shorts); shorts is what is owed on shorts.
drop function if exists public.leaderboard();
create or replace function public.leaderboard()
returns table (user_id uuid, display_name text, avatar_url text, cash numeric, invested numeric, total numeric,
               gain numeric, gain_pct numeric, positions int, trades int, joined timestamptz, shorts numeric)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.avatar_url, p.cash,
         coalesce(h.v, 0),
         p.cash + coalesce(h.v, 0),
         p.cash + coalesce(h.v, 0) - p.start_cash,
         round((p.cash + coalesce(h.v, 0) - p.start_cash) / p.start_cash * 100, 2),
         coalesce(h.n, 0)::int,
         (select count(*) from orders o where o.user_id = p.id and o.status = 'filled')::int,
         p.created_at,
         coalesce(h.s, 0)
    from profiles p
    left join (select hh.user_id, round(sum(hh.shares * pr.price), 2) v, count(*) n,
                      round(sum(case when hh.shares < 0 then -hh.shares * pr.price else 0 end), 2) s
                 from holdings hh join prices pr using (symbol) group by hh.user_id) h
      on h.user_id = p.id
   order by 6 desc, p.created_at;
$$;

-- ---------------------------------------------------------------- order filling (server only)

create or replace function public.fill_orders(p_all boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare
  o record;
  cash_now numeric;
  qty numeric;
  held numeric;
  avail numeric;
  amt numeric;
  done int := 0;
begin
  for o in
    select ord.id, ord.user_id, ord.symbol, ord.side, ord.shares, pr.price
      from orders ord join prices pr using (symbol)
     where ord.status = 'pending' and (p_all or pr.version > ord.placed_version)
     order by ord.placed_at
       for update of ord skip locked
  loop
    select cash into cash_now from profiles where id = o.user_id for update;
    select shares into held from holdings where user_id = o.user_id and symbol = o.symbol for update;
    held := coalesce(held, 0);
    -- cash that is not locked behind shorts (150% of what is owed)
    avail := greatest(cash_now - 1.5 * short_value(o.user_id), 0);

    if o.side = 'buy' then
      if held < 0 then
        update orders set status = 'rejected', filled_at = now(), note = 'You are short this ticker. Use Cover.' where id = o.id;
        continue;
      end if;
      qty := least(o.shares, trunc(avail / o.price, 4));
      if qty <= 0 then
        update orders set status = 'rejected', filled_at = now(),
               note = 'Not enough cash at the fill price.' where id = o.id;
        continue;
      end if;
      update profiles set cash = cash - qty * o.price where id = o.user_id;
      insert into holdings (user_id, symbol, shares, cost_basis)
      values (o.user_id, o.symbol, qty, qty * o.price)
      on conflict (user_id, symbol) do update
        set shares = holdings.shares + excluded.shares,
            cost_basis = holdings.cost_basis + excluded.cost_basis;
    elsif o.side = 'sell' then
      qty := least(o.shares, greatest(held, 0));
      if qty <= 0 then
        update orders set status = 'rejected', filled_at = now(),
               note = 'No shares left to sell.' where id = o.id;
        continue;
      end if;
      if qty = held then
        delete from holdings where user_id = o.user_id and symbol = o.symbol;
      else
        update holdings set cost_basis = cost_basis - round(cost_basis * qty / shares, 2),
                            shares = shares - qty
         where user_id = o.user_id and symbol = o.symbol;
      end if;
      update profiles set cash = cash + qty * o.price where id = o.user_id;
    elsif o.side = 'short' then
      if held > 0 then
        update orders set status = 'rejected', filled_at = now(), note = 'You own this ticker. Sell it before shorting.' where id = o.id;
        continue;
      end if;
      -- Collateral: after the trade, cash must be at least 150% of everything owed on shorts.
      qty := least(o.shares, trunc(avail * 2 / o.price, 4));
      if qty <= 0 then
        update orders set status = 'rejected', filled_at = now(),
               note = 'Not enough margin at the fill price.' where id = o.id;
        continue;
      end if;
      amt := round(qty * o.price, 2);
      update profiles set cash = cash + amt where id = o.user_id;
      insert into holdings (user_id, symbol, shares, cost_basis)
      values (o.user_id, o.symbol, -qty, -amt)
      on conflict (user_id, symbol) do update
        set shares = holdings.shares + excluded.shares,
            cost_basis = holdings.cost_basis + excluded.cost_basis;
    else -- cover
      qty := least(o.shares, greatest(-held, 0));
      if qty <= 0 then
        update orders set status = 'rejected', filled_at = now(),
               note = 'No short position to cover.' where id = o.id;
        continue;
      end if;
      amt := round(qty * o.price, 2);
      if qty = -held then
        delete from holdings where user_id = o.user_id and symbol = o.symbol;
      else
        update holdings set cost_basis = cost_basis - round(cost_basis * qty / -shares, 2),
                            shares = shares + qty
         where user_id = o.user_id and symbol = o.symbol;
      end if;
      -- play money: losses can empty the account but never take cash below zero
      update profiles set cash = greatest(cash - amt, 0) where id = o.user_id;
    end if;

    update orders set status = 'filled', filled_shares = qty, fill_price = o.price, filled_at = now(),
           note = case when qty < o.shares then 'Partly filled: ' || trim_scale(qty) || ' of ' || trim_scale(o.shares) || ' shares.' end
     where id = o.id;
    done := done + 1;
  end loop;
  done := done + margin_call();
  return done;
end $$;

-- If a player's cash falls under 125% of what they owe on shorts, their shorts are covered at the
-- current price, biggest first, until the account is safe again.
create or replace function public.margin_call() returns int
language plpgsql security definer set search_path = public as $$
declare
  u record;
  h record;
  cash_now numeric;
  sv numeric;
  amt numeric;
  n int := 0;
begin
  for u in select distinct user_id from holdings where shares < 0 loop
    select cash into cash_now from profiles where id = u.user_id for update;
    loop
      sv := short_value(u.user_id);
      exit when sv = 0 or cash_now >= 1.25 * sv;
      select hh.symbol, hh.shares, pr.price, pr.version into h
        from holdings hh join prices pr using (symbol)
       where hh.user_id = u.user_id and hh.shares < 0
       order by -hh.shares * pr.price desc limit 1;
      amt := round(-h.shares * h.price, 2);
      cash_now := greatest(cash_now - amt, 0);
      update profiles set cash = cash_now where id = u.user_id;
      delete from holdings where user_id = u.user_id and symbol = h.symbol;
      insert into orders (user_id, symbol, side, shares, status, placed_price, placed_version,
                          filled_shares, fill_price, filled_at, note)
      values (u.user_id, h.symbol, 'cover', -h.shares, 'filled', h.price, h.version,
              -h.shares, h.price, now(), 'Margin call: covered automatically.');
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;

-- Reads the public data.js and updates prices, then fills orders whose ticker moved.
create or replace function public.sync_prices() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  url text := (select data_url from settings);
  res record;
  doc jsonb;
  t jsonb;
  last jsonb;
begin
  select status, content into res
    from extensions.http_get(url || '?t=' || extract(epoch from now())::bigint);
  if res.status <> 200 then
    update settings set last_sync_error = 'HTTP ' || res.status;
    return 0;
  end if;

  -- data.js is "window.LSX_DATA = {...};". Keep the JSON between the first { and the last }.
  doc := substring(res.content from '\{.*\}')::jsonb;
  if doc is null or jsonb_typeof(doc -> 'tickers') is distinct from 'array' then
    update settings set last_sync_error = 'data.js had no tickers list';
    return 0;
  end if;

  for t in select * from jsonb_array_elements(doc -> 'tickers') loop
    last := t -> 'series' -> -1;
    continue when last is null or (last ->> 'c')::numeric <= 0;
    insert into prices (symbol, name, price, price_date)
    values (t ->> 's', t ->> 'name', round((last ->> 'c')::numeric, 2), (last ->> 'd')::date)
    on conflict (symbol) do update
      set name = excluded.name,
          price = excluded.price,
          price_date = excluded.price_date,
          version = prices.version + case when prices.price <> excluded.price
                                            or prices.price_date <> excluded.price_date then 1 else 0 end,
          updated_at = case when prices.price <> excluded.price
                              or prices.price_date <> excluded.price_date then now() else prices.updated_at end;
  end loop;

  update settings set last_sync = now(), last_sync_error = null;
  return fill_orders(false);
exception when others then
  update settings set last_sync_error = sqlerrm;
  return 0;
end $$;

-- ---------------------------------------------------------------- permissions

-- Newer Supabase projects do not expose tables to the website by default, so grant reads
-- explicitly. Row-level security above still decides which rows each player can see.
grant usage on schema public to anon, authenticated;
grant select on public.prices to anon, authenticated;
grant select on public.profiles, public.holdings, public.orders to authenticated;
revoke insert, update, delete, truncate on public.prices, public.profiles, public.holdings, public.orders, public.settings from anon, authenticated;
revoke select on public.settings from anon, authenticated;

revoke all on function public.fill_orders(boolean) from public, anon, authenticated;
revoke all on function public.short_value(uuid) from public, anon, authenticated;
revoke all on function public.margin_call() from public, anon, authenticated;
revoke all on function public.sync_prices() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.handle_user_updated() from public, anon, authenticated;
revoke all on function public.ensure_profile() from public, anon;
grant execute on function public.ensure_profile() to authenticated;
revoke all on function public.place_order(text, text, numeric) from public, anon;
revoke all on function public.cancel_order(bigint) from public, anon;
revoke all on function public.set_display_name(text) from public, anon;
grant execute on function public.place_order(text, text, numeric) to authenticated;
grant execute on function public.cancel_order(bigint) to authenticated;
grant execute on function public.set_display_name(text) to authenticated;
grant execute on function public.leaderboard() to anon, authenticated;

-- ---------------------------------------------------------------- schedule
-- pg_cron runs in UTC. 14:30 UTC is 9:30 AM Eastern in winter (EST);
-- change it to 13:30 in summer (EDT) if you care about the exact minute.

select cron.unschedule(jobname) from cron.job where jobname in ('lsx-sync-prices', 'lsx-market-open');
select cron.schedule('lsx-sync-prices', '*/10 * * * *', $$select public.sync_prices()$$);
select cron.schedule('lsx-market-open', '30 14 * * 1-5', $$select public.sync_prices(); select public.fill_orders(true)$$);

-- Load prices now so trading works right away.
select public.sync_prices();
