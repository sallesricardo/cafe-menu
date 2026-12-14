-- cafe_owner: dono do schema, usado só pelas migrations (Alembic)
-- cafe_app:   usado pela API em runtime; NÃO ignora RLS
CREATE ROLE cafe_owner LOGIN PASSWORD 'owner_dev' NOSUPERUSER NOBYPASSRLS;
CREATE ROLE cafe_app   LOGIN PASSWORD 'app_dev'   NOSUPERUSER NOBYPASSRLS;

CREATE DATABASE cafe OWNER cafe_owner;

\connect cafe

GRANT CONNECT ON DATABASE cafe TO cafe_app;
GRANT USAGE ON SCHEMA public TO cafe_app;

-- toda tabela/sequência criada pelo cafe_owner já nasce acessível ao cafe_app
ALTER DEFAULT PRIVILEGES FOR ROLE cafe_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cafe_app;
ALTER DEFAULT PRIVILEGES FOR ROLE cafe_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO cafe_app;
