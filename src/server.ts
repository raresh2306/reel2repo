import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";

const MAX_BODY = 1_000_000;

type Options = {
  appSecret: string;
  verifyToken: string;
  /** Must resolve only once the event is stored: Meta retries deliveries that don't get a 200. */
  onEvent: (event: unknown) => Promise<void>;
};

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createWebhookServer({ appSecret, verifyToken, onEvent }: Options): Server {
  return createServer((req, res) => {
    const end = (status: number, text = "") => {
      if (res.headersSent) return;
      res.writeHead(status, { "content-type": "text/plain" });
      res.end(text);
    };
    const url = URL.parse(req.url ?? "/", "http://localhost");
    if (url?.pathname !== "/webhook") return end(404);

    if (req.method === "GET") {
      const valid = url.searchParams.get("hub.mode") === "subscribe" && same(url.searchParams.get("hub.verify_token") ?? "", verifyToken);
      return valid ? end(200, url.searchParams.get("hub.challenge") ?? "") : end(403);
    }
    if (req.method !== "POST") return end(405);

    const chunks: Buffer[] = [];
    let size = 0;
    req.on("error", () => {});
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) end(413);
      else chunks.push(chunk);
    });
    req.on("end", async () => {
      if (size > MAX_BODY) return;
      const body = Buffer.concat(chunks);
      const expected = "sha256=" + createHmac("sha256", appSecret).update(body).digest("hex");
      if (!same(String(req.headers["x-hub-signature-256"] ?? ""), expected)) return end(401);
      let event: unknown;
      try {
        event = JSON.parse(body.toString("utf8"));
      } catch {
        return end(400);
      }
      try {
        await onEvent(event);
        end(200, "OK");
      } catch (error) {
        console.error("Could not store a webhook:", error instanceof Error ? error.message : "unknown error");
        end(500);
      }
    });
  });
}
