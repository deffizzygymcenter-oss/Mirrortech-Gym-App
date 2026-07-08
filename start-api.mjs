import { spawnSync, spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.join(__dirname, "artifacts", "api-server");

// Step 1: build
const build = spawnSync("node", ["./build.mjs"], {
  cwd: apiDir,
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production" },
});

if (build.status !== 0) {
  console.error("API server build failed — exiting.");
  process.exit(build.status ?? 1);
}

// Step 2: start
const server = spawn(
  "node",
  ["--max-old-space-size=192", "--enable-source-maps", "./dist/index.mjs"],
  {
    cwd: apiDir,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production" },
  },
);

server.on("exit", (code) => process.exit(code ?? 0));
