CREATE TABLE IF NOT EXISTS schema_migrations (
  id text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  address text NOT NULL DEFAULT '',
  city text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  diet text NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens text[] NOT NULL DEFAULT '{}',
  dislikes text[] NOT NULL DEFAULT '{}',
  default_budget integer CHECK (default_budget IS NULL OR default_budget > 0),
  suggestions_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS api_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS restaurants (
  id text PRIMARY KEY,
  name text NOT NULL,
  city text NOT NULL,
  cuisine text NOT NULL,
  -- Untrusted free text from dataset. Never send to any LLM.
  description text NOT NULL DEFAULT '',
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  rating numeric(2, 1) NOT NULL CHECK (rating >= 0 AND rating <= 5),
  open_hours text NOT NULL,
  is_open boolean NOT NULL,
  price_band smallint NOT NULL CHECK (price_band BETWEEN 1 AND 4)
);

CREATE TABLE IF NOT EXISTS dishes (
  id text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name text NOT NULL,
  veg_type text NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly boolean NOT NULL,
  spice_level smallint NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
  allergens text[] NOT NULL DEFAULT '{}',
  price integer NOT NULL CHECK (price > 0),
  prep_minutes integer NOT NULL CHECK (prep_minutes > 0),
  rating numeric(2, 1) NOT NULL CHECK (rating >= 0 AND rating <= 5)
);

CREATE TABLE IF NOT EXISTS carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text REFERENCES restaurants(id) ON DELETE SET NULL,
  excluded_allergens text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cart_items (
  cart_id uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (cart_id, dish_id)
);

CREATE TABLE IF NOT EXISTS confirmations (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_hash text NOT NULL,
  total integer NOT NULL CHECK (total >= 0),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  requires_high_value boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  total integer NOT NULL CHECK (total >= 0),
  confirmation_id text NOT NULL UNIQUE REFERENCES confirmations(id),
  placed_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);

CREATE TABLE IF NOT EXISTS order_items (
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes(id),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price integer NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (order_id, dish_id)
);

CREATE INDEX IF NOT EXISTS idx_restaurants_city_cuisine_open
  ON restaurants (city, cuisine, is_open);
CREATE INDEX IF NOT EXISTS idx_dishes_restaurant_id
  ON dishes (restaurant_id);
CREATE INDEX IF NOT EXISTS idx_dishes_veg_type
  ON dishes (veg_type);
CREATE INDEX IF NOT EXISTS idx_orders_user_placed_at
  ON orders (user_id, placed_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_tokens_user_id
  ON api_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_confirmations_user_id
  ON confirmations (user_id);
