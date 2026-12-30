import { splitMessage } from "./messages.ts";
import type { InboundMessage } from "./types.ts";

const API = "https://graph.facebook.com/v27.0";
const SHARES = new Set(["ig_reel", "ig_post", "reel", "share"]);

type Json = Record<string, any>;
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter((v) => v && typeof v === "object") : []);

/** Keeps only messages people sent to this account. Unknown shapes are skipped. */
export function parseWebhook(event: unknown, accountId: string): InboundMessage[] {
  const root = event as Json | null;
  if (root?.object !== "instagram") return [];
  return list(root.entry).flatMap((entry) => list(entry.messaging)).flatMap((item): InboundMessage[] => {
    const message = item.message as Json | undefined;
    if (!message || typeof message.mid !== "string" || message.is_echo) return [];
    if (typeof item.sender?.id !== "string" || item.sender.id === accountId || item.recipient?.id !== accountId) return [];
    const shares = list(message.attachments).filter((a) => SHARES.has(a.type));
    const caption = shares.map((a) => a.payload?.title).find((title) => typeof title === "string" && title.trim());
    return [{
      id: message.mid,
      createdAt: Number(item.timestamp) || 0,
      fromId: item.sender.id,
      text: typeof message.text === "string" ? message.text : "",
      share: shares.length || message.is_unsupported ? { caption: caption ?? null } : null,
    }];
  });
}

export class InstagramClient {
  accountId = "";
  #token: string;
  #fetch: typeof fetch;

  constructor(token: string, fetcher: typeof fetch = fetch) {
    this.#token = token;
    this.#fetch = fetcher;
  }

  /** Finds the bot account and subscribes it to message webhooks. Returns the username. */
  async connect(): Promise<string> {
    const { body } = await this.#call("/me/assigned_instagram_accounts?fields=id,username");
    const accounts = list(body.data);
    if (accounts.length !== 1) throw new Error(`The token must cover exactly one Instagram account, found ${accounts.length}`);
    this.accountId = String(accounts[0]!.id);
    await this.#call(`/${this.accountId}/subscribed_apps?subscribed_fields=messages`, { method: "POST" });
    return String(accounts[0]!.username);
  }

  /** Returns when Meta accepted the last part, by Meta's clock, so it compares with message timestamps. */
  async send(recipientId: string, text: string): Promise<number> {
    let sentAt = Date.now();
    for (const part of splitMessage(text)) {
      const { date } = await this.#call(`/${this.accountId}/messages`, {
        method: "POST",
        body: JSON.stringify({ recipient: { id: recipientId }, message: { text: part } }),
      });
      sentAt = date;
    }
    return sentAt;
  }

  // Not retried: after a timeout the message may already be delivered.
  async #call(path: string, init: RequestInit = {}): Promise<{ body: Json; date: number }> {
    const res = await this.#fetch(`${API}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${this.#token}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    const body = ((await res.json().catch(() => null)) ?? {}) as Json;
    if (!res.ok) {
      const reason = String(body.error?.message ?? "no details").replaceAll(this.#token, "<token>");
      throw new Error(`Instagram API ${res.status}: ${reason}`);
    }
    return { body, date: Date.parse(res.headers.get("date") ?? "") || Date.now() };
  }
}
