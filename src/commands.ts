import type { Command } from "./types.ts";

const LABEL = /^\d+[a-c]?(\.\d+)?$/;
const VERBS: Record<string, Command["kind"]> = {
  instaleaza: "install", install: "install",
  confirm: "confirm", confirma: "confirm",
  chat: "chat",
  detalii: "details", details: "details",
  salveaza: "save", save: "save",
  ajutor: "help", help: "help",
};

const words = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/[!.]+$/, "").split(/[\s,]+/).filter(Boolean);

/** Starts like a command, so it is more likely a mistyped one than a tool name. */
export const looksLikeCommand = (text: string) => Object.hasOwn(VERBS, words(text)[0] ?? "");

/** The whole message must be a command. Anything else returns null, so ordinary text never triggers an action. */
export function parseCommand(text: string): Command | null {
  const [verb = "", ...rest] = words(text);
  const kind = Object.hasOwn(VERBS, verb) ? VERBS[verb] : undefined;
  if (!kind) return null;
  if (kind === "help") return rest.length === 0 ? { kind } : null;

  const labels = [...new Set(kind === "install" ? rest.filter((word) => word !== "si" && word !== "and") : rest)];
  if (labels.length === 0 || !labels.every((label) => LABEL.test(label))) return null;
  if (kind === "install") return { kind, labels };
  return labels.length === 1 ? { kind, label: labels[0]! } : null;
}
