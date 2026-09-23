/**
 * PM2 Ecosystem config for iSHIELD Gym PC (local).
 *
 * The gym PC runs the restricted front-desk API, local frontend, and the
 * Hikvision tunnel. The API is loopback-only and has no background workers.
 *
 * Start everything from C:\ishield:
 *   pm2 start ecosystem.config.cjs
 *   pm2 save
 */
module.exports = {
  apps: [
    {
      name: "ishield-api",
      script: "node",
      args: "start-api-win.mjs",
      cwd: "C:\\ishield",
      env: {
        PORT: "18081",
        API_BIND_HOST: "127.0.0.1",
        LOCAL_SYNC_ONLY: "true",
        HIKVISION_LOCAL_MODE: "true",
        BACKGROUND_WORKERS_ENABLED: "false",
        NODE_ENV: "production",
      },
    },
    {
      name: "ishield-web",
      script: "node",
      args: "start-web.mjs",
      cwd: "C:\\ishield",
      env: {
        PORT: "3000",
        API_HOST: "127.0.0.1",
        API_PORT: "18081",
        NODE_ENV: "production",
      },
    },
    {
      name: "ishield-fingerprint",
      script: "python",
      args: "scripts\\fingerprint-bridge.py",
      cwd: "C:\\ishield",
      env: {
        FINGERPRINT_BRIDGE_PORT: "18082",
        NODE_ENV: "production",
      },
    },
    {
      name: "ishield-tunnel",
      script: "C:\\ishield\\ngrok.exe",
      args: "http 192.168.0.118:80 --url=audible-overprice-passover.ngrok-free.dev",
      cwd: "C:\\ishield",
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};
