@echo off
REM Wrapper lab: pg_dump del contenedor monred-pg → stdout (mon-red escribe el archivo).
REM Ignora --dbname del host; usa credenciales del compose lab.
docker exec -e PGPASSWORD=monred_lab_change_me monred-pg pg_dump -U monred -d monred -Fc
exit /b %ERRORLEVEL%
