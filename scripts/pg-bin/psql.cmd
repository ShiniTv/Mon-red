@echo off
docker exec -i -e PGPASSWORD=monred_lab_change_me monred-pg psql -U monred -d monred %*
exit /b %ERRORLEVEL%
