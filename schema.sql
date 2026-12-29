CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  username text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower ON users (lower(username));
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS favorites (
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id int NOT NULL,
  PRIMARY KEY (user_id, game_id)
);
CREATE TABLE IF NOT EXISTS friendships (
  requester_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted boolean NOT NULL DEFAULT false,
  PRIMARY KEY (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair ON friendships (LEAST(requester_id,addressee_id), GREATEST(requester_id,addressee_id));
ALTER TABLE users ADD COLUMN IF NOT EXISTS color int;
ALTER TABLE users ADD COLUMN IF NOT EXISTS allow_requests boolean NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS look jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS banned boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS corium int NOT NULL DEFAULT 0 CHECK (corium >= 0);
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_daily timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS hat text;
CREATE TABLE IF NOT EXISTS owned_items (
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item text NOT NULL,
  PRIMARY KEY (user_id, item)
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS wear jsonb NOT NULL DEFAULT '{}';
ALTER TABLE owned_items ADD COLUMN IF NOT EXISTS serial int;
CREATE TABLE IF NOT EXISTS limited_items (
  item text PRIMARY KEY,
  stock int NOT NULL,
  price int NOT NULL,
  sold int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS projects (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  template text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS parts jsonb;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS published jsonb;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS published_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE IF NOT EXISTS offsale_items (item text PRIMARY KEY);

CREATE TABLE IF NOT EXISTS toolbox_items (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL,
  parts jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reports (
  id serial PRIMARY KEY,
  reporter_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id int REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL,
  note text NOT NULL DEFAULT '',
  game text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- The built-in games are projects too, owned by the official account
ALTER TABLE projects ADD COLUMN IF NOT EXISTS official text;
CREATE UNIQUE INDEX IF NOT EXISTS projects_official ON projects (official);

-- Quick sign in: a short-lived, single-use code made on a device that is already logged in
CREATE TABLE IF NOT EXISTS quick_codes (
  user_id int PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS scripted boolean NOT NULL DEFAULT false;
-- The game's page: what its maker wrote and the picture they chose
ALTER TABLE projects ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS genre text NOT NULL DEFAULT 'All genres';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS thumbnail text;
-- Team Create: friends who can edit a project with its owner
CREATE TABLE IF NOT EXISTS project_team (
  project_id int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, user_id)
);
