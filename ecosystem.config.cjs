/**
 * PM2 Ecosystem config for iSHIELD Gym PC (local).
 *
 * One-time setup — set these in an elevated (admin) PowerShell, then
 * close and reopen your terminal before running pm2 commands:
 *
 *   [System.Environment]::SetEnvironmentVariable("DATABASE_URL", "<neon-url>", "Machine")
 *   [System.Environment]::SetEnvironmentVariable("SESSION_SECRET", "<random-string>", "Machine")
 *
 * Build the API server once before starting (or after any git pull):
 *   node artifacts\api-server\build.mjs
 *
 * Start everything:
 *   pm2 start ecosystem.config.cjs
 *   pm2 save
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
    {
      name: "ishield-api",
      script: "node",
      args: "start-api-win.mjs",
      cwd: "C:\\ishield",
      env: {
        PORT: "8080",
        NODE_ENV: "production",
      },
    },
  ],
};
