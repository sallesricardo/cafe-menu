#!/bin/bash
# Roda só na primeira inicialização do volume. Arquivos .sql em initdb.d não
# expandem variáveis de ambiente, por isso o SQL fica em db/roles.sql e este
# script passa os valores com psql -v.
set -euo pipefail

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v db_name="$POSTGRES_DB" \
  -v owner_user="$POSTGRES_USER" \
  -v app_user="$CAFE_APP_USER" \
  -v app_pass="$CAFE_APP_PASS" \
  -f /sql/roles.sql
