/**
 * PM2 Ecosystem config for iSHIELD Gym PC (local).
 *
 * Before starting ishield-api for the first time, set these Windows env vars
 * permanently so pm2 inherits them on every restart:
 *
 *   [System.Environment]::SetEnvironmentVariable("DATABASE_URL", "<your-neon-url>", "Machine")
 *   [System.Environment]::SetEnvironmentVariable("SESSION_SECRET", "<any-random-string>", "Machine")
 *
 * Then restart PowerShell/terminal before running pm2 commands.
 *
 * Also build the API server once before starting:
 *   node artifacts\api-server\build.mjs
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
      script: "artifacts/api-server/dist/index.mjs",
      interpreter: "node",
      interpreter_args: "--max-old-space-size=192 --enable-source-maps",
      cwd: "C:\\ishield\\artifacts\\api-server",
      env: {
        PORT: "8080",
        NODE_ENV: "production",
      },
    },
  ],
};
