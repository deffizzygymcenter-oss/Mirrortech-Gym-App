import { spawn } from "child_process";

const proc = spawn("pnpm", ["--filter", "@workspace/api-server", "run", "dev"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env },
});

proc.on("exit", (code) => process.exit(code ?? 0));
