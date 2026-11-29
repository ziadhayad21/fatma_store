-- Make shipping_places standalone (independent of governorates)
-- and allow orders.governorate to store either a governorate or a standalone place name.

CREATE TABLE IF NOT EXISTS public.shipping_places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  governorate text,
  name text NOT NULL,
  fee numeric(10, 2) NOT NULL CHECK (fee >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE
  r RECORD;
BEGIN
  -- 1. Drop foreign key constraint(s) on public.orders.governorate -> public.shipping_rates
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass
      AND contype = 'f'
      AND confrelid = 'public.shipping_rates'::regclass
  LOOP
    EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT %I', r.conname);
  END LOOP;

  -- 2. Make shipping_places.governorate nullable & drop FK / composite unique constraints involving governorate
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'shipping_places' AND column_name = 'governorate'
  ) THEN
    ALTER TABLE public.shipping_places ALTER COLUMN governorate DROP NOT NULL;

    FOR r IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.shipping_places'::regclass
        AND contype IN ('f', 'u')
        AND pg_get_constraintdef(oid) LIKE '%governorate%'
    LOOP
      EXECUTE format('ALTER TABLE public.shipping_places DROP CONSTRAINT %I', r.conname);
    END LOOP;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS shipping_places_name_key ON public.shipping_places (name);
