-- Banwao: custom orders for people who make things to order.
-- Every row that belongs to a shop carries shop_id, and every app query filters by it.
-- The app connects as banwao_app, which gets only the grants at the end of this file.

create table if not exists schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);

create table if not exists users (
  id bigint generated always as identity primary key,
  email text not null check (char_length(email) between 3 and 254),
  password_hash text not null,
  recovery_hash text not null,
  is_demo boolean not null default false,
  lang text not null default 'en' check (lang in ('en', 'hi', 'gu')),
  created_at timestamptz not null default now(),
  password_changed_at timestamptz not null default now()
);
create unique index if not exists users_email_key on users (lower(email));
create index if not exists users_demo_idx on users (created_at) where is_demo;

create table if not exists sessions (
  token_hash text primary key,
  user_id bigint not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions (user_id);
create index if not exists sessions_expiry_idx on sessions (expires_at);

create table if not exists shops (
  id bigint generated always as identity primary key,
  owner_id bigint not null unique references users (id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  name text not null check (char_length(name) between 1 and 60),
  about text not null default '' check (char_length(about) <= 300),
  city text not null default '' check (char_length(city) <= 60),
  whatsapp text not null default '' check (whatsapp ~ '^([0-9]{8,15})?$'),
  instagram text not null default '' check (instagram ~ '^[A-Za-z0-9._]{0,30}$'),
  upi_id text not null default '' check (char_length(upi_id) <= 100),
  upi_name text not null default '' check (char_length(upi_name) <= 60),
  advance_percent int not null default 50 check (advance_percent between 0 and 100),
  orders_per_day int not null default 3 check (orders_per_day between 1 and 500),
  lead_days int not null default 2 check (lead_days between 0 and 180),
  work_days int not null default 127 check (work_days between 1 and 127),
  revisions int not null default 2 check (revisions between 0 and 10),
  offers_delivery boolean not null default true,
  offers_pickup boolean not null default true,
  delivery_note text not null default '' check (char_length(delivery_note) <= 200),
  custom_requests boolean not null default true,
  policies text not null default '' check (char_length(policies) <= 2000),
  auto_delete_days int check (auto_delete_days between 1 and 365),
  timezone text not null default 'Asia/Kolkata',
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists blocked_days (
  shop_id bigint not null references shops (id) on delete cascade,
  day date not null,
  primary key (shop_id, day)
);

create table if not exists files (
  id bigint generated always as identity primary key,
  shop_id bigint not null references shops (id) on delete cascade,
  order_id bigint,
  purpose text not null check (purpose in ('product', 'reference', 'preview')),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'image/svg+xml')),
  bytes int not null check (bytes between 1 and 2000000),
  width int check (width between 1 and 10000),
  height int check (height between 1 and 10000),
  access_key text not null unique,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists files_shop_idx on files (shop_id);
create index if not exists files_order_idx on files (order_id) where order_id is not null;
create index if not exists files_loose_idx on files (created_at) where order_id is null and purpose <> 'product';

create table if not exists products (
  id bigint generated always as identity primary key,
  shop_id bigint not null references shops (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  price int not null check (price between 0 and 1000000),
  price_from boolean not null default false,
  lead_days int check (lead_days between 0 and 180),
  max_qty int not null default 10 check (max_qty between 1 and 999),
  options jsonb not null default '[]'::jsonb,
  photo_id bigint references files (id) on delete set null,
  active boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists products_shop_idx on products (shop_id, position, id);

create table if not exists orders (
  id bigint generated always as identity primary key,
  shop_id bigint not null references shops (id) on delete cascade,
  number int not null,
  status text not null check (status in ('new', 'awaiting_advance', 'confirmed', 'preview_sent',
    'changes_requested', 'approved', 'making', 'dispatched', 'delivered', 'cancelled')),
  kind text not null check (kind in ('product', 'custom')),
  product_id bigint references products (id) on delete set null,
  product_name text not null default '' check (char_length(product_name) <= 120),
  choices jsonb not null default '[]'::jsonb,
  quantity int not null default 1 check (quantity between 1 and 999),
  request text not null default '' check (char_length(request) <= 2000),
  budget int check (budget between 0 and 10000000),
  due_date date not null,
  fulfilment text not null check (fulfilment in ('delivery', 'pickup')),
  customer_name text not null check (char_length(customer_name) between 1 and 80),
  customer_phone text,
  customer_address text,
  customer_note text not null default '' check (char_length(customer_note) <= 1000),
  quoted_total int check (quoted_total between 0 and 100000000),
  total int check (total between 0 and 100000000),
  advance_due int check (advance_due between 0 and 100000000),
  paid int not null default 0 check (paid >= 0),
  revisions_used int not null default 0,
  status_token text not null unique,
  idem_key text,
  source text not null default 'link' check (source in ('link', 'manual', 'demo')),
  cancel_reason text not null default '' check (char_length(cancel_reason) <= 300),
  dispatch_note text not null default '' check (char_length(dispatch_note) <= 300),
  pii_deleted_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists orders_number_key on orders (shop_id, number);
create unique index if not exists orders_idem_key on orders (shop_id, idem_key) where idem_key is not null;
create index if not exists orders_board_idx on orders (shop_id, status, due_date, id);
create index if not exists orders_due_idx on orders (shop_id, due_date) where status <> 'cancelled';
create index if not exists orders_pii_idx on orders (delivered_at) where pii_deleted_at is null and status = 'delivered';

alter table files drop constraint if exists files_order_fk;
alter table files add constraint files_order_fk foreign key (order_id) references orders (id) on delete cascade;

create table if not exists payments (
  id bigint generated always as identity primary key,
  shop_id bigint not null references shops (id) on delete cascade,
  order_id bigint not null references orders (id) on delete cascade,
  amount int not null check (amount between 1 and 100000000),
  utr text not null default '' check (utr ~ '^([0-9]{12}|[A-Z0-9]{16,22})?$'),
  method text not null check (method in ('upi', 'cash', 'bank', 'other')),
  state text not null check (state in ('claimed', 'confirmed', 'rejected')),
  created_by text not null check (created_by in ('customer', 'maker')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists payments_order_idx on payments (order_id, id);
create index if not exists payments_utr_idx on payments (shop_id, utr) where utr <> '';

create table if not exists previews (
  id bigint generated always as identity primary key,
  shop_id bigint not null references shops (id) on delete cascade,
  order_id bigint not null references orders (id) on delete cascade,
  version int not null,
  note text not null default '' check (char_length(note) <= 500),
  file_ids bigint[] not null,
  response text check (response in ('approved', 'changes')),
  response_note text not null default '' check (char_length(response_note) <= 1000),
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (order_id, version)
);

-- The order history. The app can add to it and read it, never change or remove a line.
create table if not exists order_events (
  id bigint generated always as identity primary key,
  shop_id bigint not null references shops (id) on delete cascade,
  order_id bigint not null references orders (id) on delete cascade,
  at timestamptz not null default now(),
  actor text not null check (actor in ('maker', 'customer', 'system')),
  type text not null check (char_length(type) <= 40),
  data jsonb not null default '{}'::jsonb
);
create index if not exists order_events_order_idx on order_events (order_id, id);

create table if not exists rate_hits (
  key text not null,
  bucket bigint not null,
  count int not null default 1,
  primary key (key, bucket)
);

-- Least privilege for the app role.
revoke all on all tables in schema public from banwao_app;
grant select, insert, update, delete on users, sessions, shops, blocked_days, files, products, rate_hits to banwao_app;
grant select, insert, update on orders, payments, previews to banwao_app;
grant select, insert on order_events to banwao_app;
grant usage on all sequences in schema public to banwao_app;
