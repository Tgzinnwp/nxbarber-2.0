-- Execute no projeto NxBarber, depois da migração 003, como proprietário das tabelas.
BEGIN;
DO $$
BEGIN
  IF to_regclass('nxbarber.pending_email_changes') IS NULL THEN
    RAISE EXCEPTION 'Aplique as migrações de NxBarber antes de configurar RLS.';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='nxbarber_tenant') THEN
    CREATE ROLE nxbarber_tenant NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='nxbarber_backend') THEN
    CREATE ROLE nxbarber_backend LOGIN NOINHERIT;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname IN ('nxbarber_backend','nxbarber_tenant')
      AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolinherit)) THEN
    RAISE EXCEPTION 'Revise os privilégios dos papéis existentes antes de continuar.';
  END IF;
END $$;
GRANT nxbarber_tenant TO nxbarber_backend;
GRANT USAGE ON SCHEMA nxbarber TO nxbarber_backend,nxbarber_tenant;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA nxbarber TO nxbarber_backend;
REVOKE INSERT,UPDATE,DELETE ON nxbarber.schema_migrations FROM nxbarber_backend;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA nxbarber TO nxbarber_backend;
GRANT SELECT,UPDATE ON nxbarber.shops TO nxbarber_tenant;
GRANT SELECT ON nxbarber.photos,nxbarber.shop_primary_barbers TO nxbarber_tenant;
GRANT SELECT,INSERT,UPDATE ON nxbarber.bookings,nxbarber.team,nxbarber.services,nxbarber.ledger,nxbarber.shop_responsibles TO nxbarber_tenant;

DO $$
DECLARE
  item record;
  column_name text;
BEGIN
  FOR item IN SELECT tablename FROM pg_tables WHERE schemaname='nxbarber' LOOP
    EXECUTE format('ALTER TABLE nxbarber.%I ENABLE ROW LEVEL SECURITY',item.tablename);
    EXECUTE format('DROP POLICY IF EXISTS backend_access ON nxbarber.%I',item.tablename);
    EXECUTE format('CREATE POLICY backend_access ON nxbarber.%I TO nxbarber_backend USING (true) WITH CHECK (true)',item.tablename);
    IF item.tablename IN ('shops','bookings','team','services','ledger','shop_responsibles','photos','shop_primary_barbers') THEN
      column_name := CASE WHEN item.tablename='shops' THEN 'id' ELSE 'shop' END;
      EXECUTE format('DROP POLICY IF EXISTS tenant_access ON nxbarber.%I',item.tablename);
      EXECUTE format('CREATE POLICY tenant_access ON nxbarber.%I TO nxbarber_tenant USING (%I=current_setting(''nxbarber.shop'',true)) WITH CHECK (%I=current_setting(''nxbarber.shop'',true))',item.tablename,column_name,column_name);
    END IF;
  END LOOP;
END $$;
COMMIT;
