import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

const MAX_BODY = 1_000_000;
const MAX_CONNECT_BODY = 10_000;

type Options = {
  appSecret: string;
  verifyToken: string;
  /** Must resolve only once the event is stored: Meta retries deliveries that don't get a 200. */
  onEvent: (event: unknown) => Promise<void>;
  /** Handles POST requests under /connect/. */
  connect?: (path: string, body: string, req: IncomingMessage, res: ServerResponse) => Promise<void>;
};

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createWebhookServer({ appSecret, verifyToken, onEvent, connect }: Options): Server {
  return createServer((req, res) => {
    const end = (status: number, text = "") => {
      if (res.headersSent) return;
      res.writeHead(status, { "content-type": "text/plain" });
      res.end(text);
    };
    const url = URL.parse(req.url ?? "/", "http://localhost");
    const path = url?.pathname ?? "";
    const forConnect = connect !== undefined && path.startsWith("/connect/");
    if (!url || (path !== "/webhook" && !forConnect)) return end(404);

    if (req.method === "GET" && !forConnect) {
      const valid = url.searchParams.get("hub.mode") === "subscribe" && same(url.searchParams.get("hub.verify_token") ?? "", verifyToken);
      return valid ? end(200, url.searchParams.get("hub.challenge") ?? "") : end(403);
    }
    if (req.method !== "POST") return end(405);

    const limit = forConnect ? MAX_CONNECT_BODY : MAX_BODY;
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("error", () => {});
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) end(413);
      else chunks.push(chunk);
    });
    req.on("end", async () => {
      if (size > limit) return;
      const body = Buffer.concat(chunks);
      if (forConnect) {
        return void connect(path, body.toString("utf8"), req, res).catch((error) => {
          console.error("Could not answer a computer:", error instanceof Error ? error.name : "error");
          end(500);
        });
      }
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
