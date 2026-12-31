import type { Command } from "./types.ts";

type LabelKind = "install" | "confirm" | "chat" | "details" | "save" | "help";
const LABEL = /^\d+[a-c]?(\.\d+)?$/;
const VERBS: Record<string, LabelKind> = {
  instaleaza: "install", install: "install",
  confirm: "confirm", confirma: "confirm",
  chat: "chat",
  detalii: "details", details: "details",
  salveaza: "save", save: "save",
  ajutor: "help", help: "help",
};

const ALL = ["tot", "toate", "all"];

const words = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/[!.]+$/, "").split(/[\s,]+/).filter(Boolean);

const FRIEND_VERBS = ["invita", "invite", "prieteni", "friends", "scoate", "remove", "sterge", "delete", "conecteaza", "connect", "deconecteaza", "disconnect"];

/** Starts like a command, so it is more likely a mistyped one than a tool name. */
export function looksLikeCommand(text: string): boolean {
  const verb = words(text)[0] ?? "";
  return Object.hasOwn(VERBS, verb) || FRIEND_VERBS.includes(verb);
}

const SMALL_TALK = /^(ms|mersi|merci|multumesc|multam|thanks|thank you|thx|ty|ok|okay|oki|da|nu|yes|no|salut|buna|hey|hello|hi|hei|super|bravo|perfect|gata|cool|nice|noapte buna|buna ziua|lol|haha)( mult| frumos| frate| mersi| so much| bro)?$/;
const ASKING = /^(?:(?:caut[ăa]|g[ăa]se[șsş]te)(?:-?mi)?|search(?: for)?|find(?: me)?|the|skill(?:-?ul)?|repo(?:-?ul)?)(?:\s*:\s*|\s+)/iu;

/** The name in a message like "caută skillul caveman". Empty when there is nothing to look for. */
export function searchedName(text: string): string {
  let name = text.normalize("NFC").trim().replace(/[!?.\s]+$/, "");
  while (ASKING.test(name)) name = name.replace(ASKING, "");
  name = name.replace(/^["“”„'«]+|["“”»']+$/g, "").trim();
  return SMALL_TALK.test(words(name).join(" ")) || !/[\p{L}\d]{2}/u.test(name) ? "" : name;
}

function parseFriendCommand(text: string): Command | null {
  const plain = words(text).join(" ");
  if (plain === "prieteni" || plain === "friends") return { kind: "friends" };
  if (plain === "conecteaza" || plain === "connect") return { kind: "connect" };
  if (plain === "deconecteaza" || plain === "disconnect") return { kind: "disconnect" };
  if (plain === "sterge datele mele" || plain === "delete my data") return { kind: "forget" };
  const number = plain.match(/^(?:scoate|remove) (\d{1,6})$/)?.[1];
  if (number) return { kind: "remove", number: Number(number) };
  const name = text.normalize("NFC").trim().match(/^(?:invit[ăa]|invite) +(@?[\p{L}\p{N}_][\p{L}\p{N}_ .-]{0,29})$/iu)?.[1];
  return name ? { kind: "invite", name } : null;
}

/** The whole message must be a command. Anything else returns null, so ordinary text never triggers an action. */
export function parseCommand(text: string): Command | null {
  const [verb = "", ...rest] = words(text);
  const kind = Object.hasOwn(VERBS, verb) ? VERBS[verb] : undefined;
  if (!kind) return parseFriendCommand(text);
  if (kind === "help") return rest.length === 0 ? { kind } : null;

  const all = (kind === "install" || kind === "confirm") && rest.some((word) => ALL.includes(word));
  const labels = [...new Set(rest.filter((word) => !(all && ALL.includes(word)) && !(kind === "install" && ["si", "and"].includes(word))))];
  if (!labels.every((label) => LABEL.test(label) && !(all && label.includes(".")))) return null;
  if (kind === "install") return all ? { kind, labels, all } : labels.length ? { kind, labels } : null;
  if (labels.length !== 1) return null;
  return kind === "confirm" && all ? { kind, label: labels[0]!, all } : { kind, label: labels[0]! };
}
