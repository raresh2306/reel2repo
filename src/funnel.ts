import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

/** Publishes the local port through Tailscale Funnel for as long as the bot runs. */
export async function startFunnel(port: number, log: (message: string) => void): Promise<{ url: string; stop: () => void }> {
  let status: { BackendState?: string; Self?: { DNSName?: string } };
  try {
    status = JSON.parse((await exec("tailscale", ["status", "--json"], { timeout: 10_000 })).stdout);
  } catch {
    throw new Error("Could not run Tailscale. Install it, or set TAILSCALE_FUNNEL=false and use your own public HTTPS address");
  }
  const host = status.Self?.DNSName?.replace(/\.$/, "");
  if (status.BackendState !== "Running" || !host) throw new Error("Tailscale is not connected. Open the Tailscale app, connect, then start the bot again");

  let child: ChildProcess | null = null;
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const start = () => {
    let output = "";
    const current = spawn("tailscale", ["funnel", String(port)], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    child = current;
    for (const stream of [current.stdout, current.stderr]) {
      stream.on("data", (chunk) => {
        output = (output + chunk).slice(-1000);
        // Printed when Funnel still has to be enabled; the command then waits without exiting.
        if (String(chunk).includes("login.tailscale.com")) log(String(chunk).trim());
      });
    }
    current.on("error", (error) => { output = error.message; });
    current.on("close", () => {
      if (stopped) return;
      log(`Funnel stopped, retrying in 15 seconds. ${output.trim()}`);
      timer = setTimeout(start, 15_000);
    });
  };
  start();
  return {
    url: `https://${host}/webhook`,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      child?.kill();
    },
  };
}
