-- Executado por db/init/01-roles.sh (que passa as variáveis via psql -v).
-- O banco (POSTGRES_DB) e o superusuário (POSTGRES_USER) já foram criados pela imagem.
--   :"x" -> identificador entre aspas      :'x' -> literal de texto

-- papel da API em runtime: NÃO ignora RLS
CREATE ROLE :"app_user" LOGIN PASSWORD :'app_pass' NOSUPERUSER NOBYPASSRLS;

GRANT CONNECT ON DATABASE :"db_name" TO :"app_user";
GRANT USAGE ON SCHEMA public TO :"app_user";

-- toda tabela/sequência criada pelo dono (quem roda as migrations) já nasce acessível à API
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO :"app_user";
