import { spawn } from "child_process";

const proc = spawn("pnpm", ["--filter", "@workspace/gym-app", "run", "serve"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env },
});

proc.on("exit", (code) => process.exit(code ?? 0));
