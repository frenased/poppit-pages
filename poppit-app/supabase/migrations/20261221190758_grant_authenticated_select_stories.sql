-- The stories SELECT RLS policy already limits visible rows; this grants the
-- authenticated role the table privilege required for that policy to run.
GRANT SELECT ON TABLE public.stories TO authenticated;
