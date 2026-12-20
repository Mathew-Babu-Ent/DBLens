export const DEMOS = [
  {
    id: 'saas',
    icon: '🏢',
    badge: 'PostgreSQL',
    name: 'SaaS Multi-Tenant Core',
    description: 'Enums, views, CASCADE chains & intentional flaws for X-Ray linter.',
    format: 'sql',
    content: `
CREATE TYPE member_role AS ENUM ('owner', 'admin', 'member', 'viewer');
CREATE TYPE sub_status AS ENUM ('trialing', 'active', 'past_due', 'canceled');

CREATE TABLE auth_organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(120) NOT NULL,
  slug varchar(80) NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email varchar(255) NOT NULL UNIQUE,
  full_name varchar(120) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES auth_organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  role member_role NOT NULL DEFAULT 'member',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_memberships_org_user ON auth_memberships (organization_id, user_id);

CREATE TABLE billing_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL UNIQUE REFERENCES auth_organizations(id) ON DELETE CASCADE,
  plan_code varchar(40) NOT NULL DEFAULT 'starter',
  status sub_status NOT NULL DEFAULT 'trialing',
  monthly_cents integer NOT NULL DEFAULT 0
);

CREATE TABLE billing_invoices (
  id serial PRIMARY KEY,
  subscription_id uuid NOT NULL REFERENCES billing_subscriptions(id) ON DELETE CASCADE,
  amount_cents integer NOT NULL,
  paid_at timestamptz
);

CREATE TABLE app_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES auth_organizations(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  title varchar(140) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_projects_org ON app_projects (organization_id);

CREATE TABLE auditEvents (
  organization_id uuid NOT NULL REFERENCES auth_organizations(id) ON DELETE CASCADE,
  actor_id integer REFERENCES auth_users(id) ON DELETE SET NULL,
  event_type varchar(80) NOT NULL,
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE temp_notes (
  note_key varchar(60),
  content text
);

CREATE VIEW active_subscriptions AS
  SELECT o.name, s.plan_code, s.status
  FROM auth_organizations o
  JOIN billing_subscriptions s ON s.organization_id = o.id
  WHERE s.status = 'active';
`
  },
  {
    id: 'shopflow',
    icon: '🛒',
    badge: 'MySQL + Data',
    name: 'ShopFlow E-Commerce',
    description: 'Includes realistic INSERT sample rows for Data Peek & Column Profiler.',
    format: 'sql',
    content: `
CREATE TABLE \`categories\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`name\` VARCHAR(100) NOT NULL,
  \`slug\` VARCHAR(100) NOT NULL UNIQUE,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB;

CREATE TABLE \`products\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`category_id\` INT NOT NULL,
  \`title\` VARCHAR(160) NOT NULL,
  \`price\` DECIMAL(10,2) NOT NULL,
  \`stock\` INT NOT NULL DEFAULT 0,
  \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (\`id\`),
  KEY \`idx_products_cat\` (\`category_id\`),
  FOREIGN KEY (\`category_id\`) REFERENCES \`categories\`(\`id\`) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE \`customers\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`email\` VARCHAR(255) NOT NULL UNIQUE,
  \`full_name\` VARCHAR(120) NOT NULL,
  \`tier\` VARCHAR(30) NOT NULL DEFAULT 'standard',
  \`created_at\` DATETIME NOT NULL,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB;

CREATE TABLE \`orders\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`customer_id\` INT NOT NULL,
  \`status\` VARCHAR(30) NOT NULL,
  \`total\` DECIMAL(10,2) NOT NULL,
  \`created_at\` DATETIME NOT NULL,
  PRIMARY KEY (\`id\`),
  KEY \`idx_orders_customer\` (\`customer_id\`),
  FOREIGN KEY (\`customer_id\`) REFERENCES \`customers\`(\`id\`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE \`order_items\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`order_id\` INT NOT NULL,
  \`product_id\` INT NOT NULL,
  \`qty\` INT NOT NULL,
  \`unit_price\` DECIMAL(10,2) NOT NULL,
  PRIMARY KEY (\`id\`),
  KEY \`idx_oi_order\` (\`order_id\`),
  FOREIGN KEY (\`order_id\`) REFERENCES \`orders\`(\`id\`) ON DELETE CASCADE,
  FOREIGN KEY (\`product_id\`) REFERENCES \`products\`(\`id\`) ON DELETE RESTRICT
) ENGINE=InnoDB;

INSERT INTO \`categories\` (\`id\`, \`name\`, \`slug\`) VALUES
  (1, 'Audio', 'audio'),
  (2, 'Keyboards', 'keyboards'),
  (3, 'Monitors', 'monitors'),
  (4, 'Storage', 'storage');

INSERT INTO \`products\` (\`id\`, \`category_id\`, \`title\`, \`price\`, \`stock\`, \`is_active\`) VALUES
  (1, 1, 'Studio Monitor Headphones', 179.99, 42, 1),
  (2, 1, 'USB Condenser Mic', 129.00, 18, 1),
  (3, 2, 'Tactile Mechanical Keyboard', 149.50, 35, 1),
  (4, 3, '27-inch 4K IPS Display', 419.00, 11, 1),
  (5, 4, 'NVMe Portable SSD 2TB', 189.95, 29, 1),
  (6, 2, 'Low-Profile Wireless Board', 119.00, 0, 0);

INSERT INTO \`customers\` (\`id\`, \`email\`, \`full_name\`, \`tier\`, \`created_at\`) VALUES
  (1, 'maya.nair@example.com', 'Maya Nair', 'pro', '2026-09-12 09:30:00'),
  (2, 'liam.carter@example.com', 'Liam Carter', 'standard', '2026-10-03 14:15:00'),
  (3, 'aarav.patel@example.com', 'Aarav Patel', 'pro', '2026-10-18 11:00:00'),
  (4, 'zara.chen@example.com', 'Zara Chen', 'vip', '2026-11-01 16:45:00'),
  (5, 'noah.silva@example.com', 'Noah Silva', 'standard', '2026-11-22 08:20:00');

INSERT INTO \`orders\` (\`id\`, \`customer_id\`, \`status\`, \`total\`, \`created_at\`) VALUES
  (101, 1, 'delivered', 329.49, '2026-11-05 10:12:00'),
  (102, 2, 'shipped', 419.00, '2026-11-18 15:40:00'),
  (103, 3, 'paid', 189.95, '2026-11-25 12:05:00'),
  (104, 1, 'paid', 129.00, '2026-12-01 17:30:00'),
  (105, 4, 'pending', 568.50, '2026-12-08 09:50:00');

INSERT INTO \`order_items\` (\`id\`, \`order_id\`, \`product_id\`, \`qty\`, \`unit_price\`) VALUES
  (1, 101, 1, 1, 179.99),
  (2, 101, 3, 1, 149.50),
  (3, 102, 4, 1, 419.00),
  (4, 103, 5, 1, 189.95),
  (5, 104, 2, 1, 129.00),
  (6, 105, 4, 1, 419.00),
  (7, 105, 3, 1, 149.50);
`
  },
  {
    id: 'chinook',
    icon: '🎸',
    badge: 'SQLite DDL',
    name: 'Chinook Music Store',
    description: 'Deep relational FK chains ideal for Blast-Radius & Lineage tracing.',
    format: 'sql',
    content: `
CREATE TABLE artists (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE albums (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE
);
CREATE INDEX idx_albums_artist ON albums(artist_id);

CREATE TABLE genres (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE tracks (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  album_id INTEGER REFERENCES albums(id) ON DELETE CASCADE,
  genre_id INTEGER REFERENCES genres(id) ON DELETE SET NULL,
  duration_ms INTEGER NOT NULL,
  unit_price REAL NOT NULL
);
CREATE INDEX idx_tracks_album ON tracks(album_id);

CREATE TABLE playlists (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE playlist_tracks (
  playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  PRIMARY KEY (playlist_id, track_id)
);

CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  full_name TEXT NOT NULL,
  title TEXT,
  reports_to INTEGER REFERENCES employees(id) ON DELETE SET NULL
);

CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  support_rep_id INTEGER REFERENCES employees(id) ON DELETE SET NULL
);

CREATE TABLE invoices (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  invoice_date TEXT NOT NULL,
  total REAL NOT NULL
);
CREATE INDEX idx_invoices_customer ON invoices(customer_id);

CREATE TABLE invoice_lines (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE RESTRICT,
  unit_price REAL NOT NULL,
  quantity INTEGER NOT NULL
);
CREATE INDEX idx_invoicelines_invoice ON invoice_lines(invoice_id);
`
  },
  {
    id: 'pulse',
    icon: '📡',
    badge: 'Nested JSON',
    name: 'Pulse Social API',
    description: 'Nested NoSQL JSON dataset with automatic schema & FK inference.',
    format: 'json',
    content: JSON.stringify({
      users: [
        {
          id: 'u-1',
          username: 'maya_dev',
          email: 'maya@pulse.io',
          verified: true,
          posts: [
            { id: 'p-101', title: 'Launching DBLens v1', likes: 128, published_at: '2026-11-12T10:00:00Z' },
            { id: 'p-102', title: 'Why local-first tools win', likes: 84, published_at: '2026-11-28T15:30:00Z' }
          ]
        },
        {
          id: 'u-2',
          username: 'liam_db',
          email: 'liam@pulse.io',
          verified: false,
          posts: [
            { id: 'p-103', title: 'Postgres Indexing Deep Dive', likes: 215, published_at: '2026-12-03T08:15:00Z' }
          ]
        }
      ],
      comments: [
        { id: 'c-1', posts_id: 'p-101', users_id: 'u-2', body: 'Incredible zero-dep tool!', created_at: '2026-11-12T11:20:00Z' },
        { id: 'c-2', posts_id: 'p-103', users_id: 'u-1', body: 'Bookmarked this guide.', created_at: '2026-12-03T09:40:00Z' }
      ]
    }, null, 2)
  }
];
