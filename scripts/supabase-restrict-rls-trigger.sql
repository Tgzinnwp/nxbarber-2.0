-- Executar como proprietário da função no projeto Supabase do NxBarber.
BEGIN;

DO $$
BEGIN
  IF to_regclass('nxbarber.schema_migrations') IS NULL OR NOT EXISTS (
    SELECT FROM pg_event_trigger
    WHERE evtfoid = to_regprocedure('public.rls_auto_enable()')
  ) THEN
    RAISE EXCEPTION 'Confira o projeto NxBarber e o gatilho antes de aplicar esta mudança.';
  END IF;
END
$$;

REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

COMMIT;
