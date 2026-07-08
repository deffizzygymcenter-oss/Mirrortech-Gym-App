module.exports = {
  apps: [
    {
      name: "ishield-web",
      script: "node",
      args: "start-web.mjs",
      cwd: "C:\\ishield",
      env: {
        PORT: "3000",
        BASE_PATH: "/",
        NODE_ENV: "production",
      },
    },
    {
      name: "ishield-api",
      script: "node",
      args: "start-api.mjs",
      cwd: "C:\\ishield",
      env: {
        PORT: "8080",
        NODE_ENV: "production",
      },
    },
  ],
};
