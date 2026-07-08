import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(__dirname, "proxy-server.mjs");

const proc = spawn(process.execPath, [script], {
  stdio: "inherit",
  env: { ...process.env },
});

proc.on("exit", (code) => process.exit(code ?? 0));
