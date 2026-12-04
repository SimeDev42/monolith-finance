import { spawn } from "node:child_process";
import path from "node:path";
import { loadDotEnv, resolvePort } from "./load-env.mjs";

loadDotEnv();

const rawArgs = process.argv.slice(2);
const hasExplicitPort = rawArgs.some(
  (arg) =>
    arg === "-p" ||
    arg === "--port" ||
    arg.startsWith("--port=") ||
    arg.startsWith("-p=")
);

const args = [...rawArgs];
if (!hasExplicitPort) {
  args.push("-p", String(resolvePort()));
}

const nextCmd = process.platform === "win32" ? "next.cmd" : "next";
const nextBin = path.join(process.cwd(), "node_modules", ".bin", nextCmd);

const child = spawn(nextBin, args, {
  stdio: "inherit",
  env: process.env,
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (!child.killed) {
      child.kill(signal);
    }
  });
}

child.on("exit", (code, signal) => {
  if (signal) {
    process.exit(1);
  }
  process.exit(code ?? 0);
});
