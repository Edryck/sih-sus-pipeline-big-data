-- {role} e {password} são preenchidos pelo load.py a partir do SUPABASE_RO_URL (a senha nunca fica no repo)
DO $do$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = {role_name}) THEN
        CREATE ROLE {role} LOGIN PASSWORD {password};
    ELSE
        ALTER ROLE {role} LOGIN PASSWORD {password};
    END IF;
END
$do$;

GRANT USAGE ON SCHEMA dw TO {role};
GRANT SELECT ON ALL TABLES IN SCHEMA dw TO {role};
ALTER DEFAULT PRIVILEGES IN SCHEMA dw GRANT SELECT ON TABLES TO {role};
