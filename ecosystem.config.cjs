/**
 * PM2 Ecosystem config for iSHIELD Gym PC (local).
 *
 * One-time setup before starting ishield-api:
 *
 * 1. Set permanent Windows env vars (elevated/admin PowerShell):
 *      [System.Environment]::SetEnvironmentVariable("DATABASE_URL", "<neon-url>", "Machine")
 *      [System.Environment]::SetEnvironmentVariable("SESSION_SECRET", "<random-string>", "Machine")
 *
 * 2. Build the API server (normal PowerShell at C:\ishield):
 *      node artifacts\api-server\build.mjs
 *
 * 3. Start with the direct command (bypasses this file for ishield-api):
 *      pm2 start "C:\ishield\artifacts\api-server\dist\index.mjs" --name ishield-api --interpreter node --interpreter-args "--max-old-space-size=192 --enable-source-maps"
 *
 * 4. Save:
 *      pm2 save
 *
 * ishield-web uses this file normally:
 *      pm2 start ecosystem.config.cjs --only ishield-web
 */
module.exports = {
  apps: [
    {
      name: "ishield-web",
      script: "node",
      args: "start-web.mjs",
      cwd: "C:\\ishield",
      env: {
        PORT: "3000",
        API_PORT: "8080",
        BASE_PATH: "/",
        NODE_ENV: "production",
      },
    },
  ],
};
