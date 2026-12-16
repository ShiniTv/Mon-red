@echo off
REM Wrapper lab: pg_restore lee dump por stdin (-) desde mon-red.
docker exec -i -e PGPASSWORD=monred_lab_change_me monred-pg pg_restore -U monred -d monred --clean --if-exists --no-owner
exit /b %ERRORLEVEL%
