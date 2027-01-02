@echo off
cd /d "%~dp0"
echo SpotiQueue setup
echo.

if not exist .env (
    copy env.example .env
    echo Created .env. Set DATABASE_URL, SESSION_SECRET, ENCRYPTION_KEY and PUBLIC_ORIGIN.
) else (
    echo .env already exists.
)

echo.
echo Installing dependencies...
call npm run install:all

echo.
echo Setup complete. Next steps:
echo 1. Edit .env and set DATABASE_URL, SESSION_SECRET, ENCRYPTION_KEY and PUBLIC_ORIGIN
echo 2. Run 'npm run dev' for development
echo 3. Or run 'docker compose up -d --build' for production
echo 4. Open /account/ to create your admin account
echo.
pause
