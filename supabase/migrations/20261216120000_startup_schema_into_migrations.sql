-- The backend used to run schema DDL on every boot (app/main.py
-- _run_startup_migrations and scripts/setup_{audit_chain,data_protection,
-- dsar_workflow}_tables.py). Everything it created already has a migration
-- (20260403, 20260405, 20260406, 20260418, 20260523, 20261114 reconcile)
-- except the two parts below. Both are idempotent.

ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NULL;

-- Deleting an idea must delete its children: every foreign key that references
-- ideas(idea_id) is ON DELETE CASCADE (Task #48; the 20260418 migration fixed the
-- known tables, this also covers any added since).
DO $$
DECLARE
    fk RECORD;
BEGIN
    FOR fk IN
        SELECT tc.table_name, tc.constraint_name
        FROM information_schema.table_constraints AS tc
        JOIN information_schema.referential_constraints AS rc
          ON tc.constraint_name = rc.constraint_name
         AND tc.table_schema = rc.constraint_schema
        JOIN information_schema.constraint_column_usage AS ccu
          ON ccu.constraint_name = tc.constraint_name
         AND ccu.constraint_schema = tc.table_schema
        WHERE tc.constraint_type = 'FOREIGN KEY'
          AND tc.table_schema = 'public'
          AND ccu.table_name = 'ideas'
          AND ccu.column_name = 'idea_id'
          AND rc.delete_rule <> 'CASCADE'
    LOOP
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', fk.table_name, fk.constraint_name);
        EXECUTE format(
            'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (idea_id) REFERENCES ideas(idea_id) ON DELETE CASCADE',
            fk.table_name, fk.constraint_name
        );
    END LOOP;
END $$;
