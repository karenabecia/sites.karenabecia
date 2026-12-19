-- Supabase Black26: expose mapas in PostgREST while preserving existing schemas.
-- The dashboard was unavailable during deployment; reconcile its exposed-schema
-- settings before changing the other apps, then reset this role override.
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, uaulingo, black26, mapas';
notify pgrst, 'reload config';

