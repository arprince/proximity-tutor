// Development: runs the API server, restarting it on changes, and Vite, which serves the page with
// hot reloading and forwards /api to the server. Open the address Vite prints.

import { spawn } from "node:child_process";

const children = [
  spawn("node", ["--disable-warning=ExperimentalWarning", "--watch", "src/server.ts"], { stdio: "inherit" }),
  spawn("npx", ["vite"], { stdio: "inherit" }),
];

function stop(): void {
  for (const child of children) child.kill();
}

for (const child of children) child.on("exit", stop);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
