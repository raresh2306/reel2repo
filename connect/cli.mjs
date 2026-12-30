#!/usr/bin/env node
import { main } from "./client.mjs";

const stop = new AbortController();
process.once("SIGINT", () => {
  // The first Ctrl+C lets a running install finish. The second one is Node's default and ends at once.
  stop.abort();
});
main(process.argv.slice(2), { signal: stop.signal }).then(() => process.exit(0), (error) => {
  console.error(error.message);
  process.exit(1);
});
