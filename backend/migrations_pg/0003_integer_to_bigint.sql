-- Paridad con SQLite/sqlx: columnas INTEGER (INT4) → BIGINT para decode i64 en Rust.
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT c.table_name, c.column_name
        FROM information_schema.columns c
        WHERE c.table_schema = 'public'
          AND c.data_type = 'integer'
          AND c.table_name NOT LIKE 'pg_%'
    LOOP
        EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE BIGINT USING %I::bigint',
            r.table_name,
            r.column_name,
            r.column_name
        );
    END LOOP;
END $$;
