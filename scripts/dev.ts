// Development: runs the API server, restarting it on changes, and Vite, which serves the page with
// hot reloading and forwards /api to the server. Open the address Vite prints.

import { spawn } from "node:child_process";

// Both run on this Node directly: on Windows, `npx` is a .cmd file that spawn can't start.
const children = [
  spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--watch", "src/server.ts"], { stdio: "inherit" }),
  spawn(process.execPath, ["node_modules/vite/bin/vite.js"], { stdio: "inherit" }),
];

function stop(): void {
  for (const child of children) child.kill();
}

for (const child of children) child.on("exit", stop);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
