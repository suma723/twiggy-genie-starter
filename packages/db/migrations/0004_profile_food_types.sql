ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS food_types text[];

ALTER TABLE profiles
  DROP CONSTRAINT IF EXISTS profiles_food_types_check;

ALTER TABLE profiles
  ADD CONSTRAINT profiles_food_types_check
  CHECK (
    food_types IS NULL
    OR (
      cardinality(food_types) >= 1
      AND food_types <@ ARRAY['veg', 'egg', 'nonveg', 'jain']::text[]
      AND (
        NOT ('jain' = ANY(food_types))
        OR cardinality(food_types) = 1
      )
    )
  );
