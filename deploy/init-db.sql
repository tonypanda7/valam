-- Executed once by the official Postgres image on a fresh volume.
\getenv app_password VALAM_DB_PASSWORD
CREATE ROLE valam LOGIN PASSWORD :'app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
ALTER DATABASE valam OWNER TO valam;
ALTER SCHEMA public OWNER TO valam;
