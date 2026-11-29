-- Complete cleanup of the old nested Places-inside-Governorate schema:
-- Drop the deprecated governorate column (and any remaining dependent indexes/constraints)
-- from public.shipping_places, while leaving historical public.orders data untouched.

ALTER TABLE public.shipping_places
  DROP COLUMN IF EXISTS governorate CASCADE;
