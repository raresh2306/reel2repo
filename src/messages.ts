import type { Candidate, Lang, ListEntry, Prompt, RepoInfo, Risk } from "./types.ts";
import { isSuspicious } from "./github.ts";

type Texts = {
  help: string;
  found: (count: number) => string;
  notOnGitHub: (name: string) => string;
  notChecked: (name: string) => string;
  skipped: (count: number) => string;
  ambiguous: (name: string) => string;
  guess: string;
  reply: (label: string) => string;
  replyGuess: (label: string) => string;
  skill: string;
  skills: (count: number) => string;
  repo: string;
  updated: string;
  risks: Record<Risk, string>;
  noRisks: string;
  noCaption: string;
  nothingFound: string;
  commentKeyword: (word: string) => string;
  needsAi: string;
  onlyGitHub: string;
  docPrivate: string;
  promptFound: string;
  promptSuspicious: string;
  replySave: (label: string, name: string) => string;
  saved: (name: string) => string;
  noList: string;
  oldList: string;
  unknownLabel: (label: string) => string;
  chooseSkill: (label: string, repo: string, guess: boolean) => string;
  noSkill: (label: string, repo: string) => string;
  confirmGuess: (label: string, repo: string) => string;
  installed: (skill: string, sha: string, agents: string) => string;
  alreadyInstalled: (skill: string) => string;
  installFailed: (skill: string) => string;
  chatOpened: (repo: string) => string;
  chatMissing: string;
  failed: string;
  interrupted: (command: string) => string;
  paired: string;
  evidence: string;
};

export const texts: Record<Lang, Texts> = {
  ro: {
    help: "Dă-mi share la un reel sau la o postare, ori lipește un link GitHub sau Google Docs.\n\nComenzi:\ninstalează 1\nchat 1\ndetalii 1\nconfirm 1a (pentru presupuneri)\nsalvează 1 (pentru prompturi)",
    found: (n) => (n === 1 ? "Am găsit 1 repo:" : `Am găsit ${n} repo-uri:`),
    notOnGitHub: (name) => `✗ ${name}: negăsit pe GitHub`,
    notChecked: (name) => `✗ ${name}: nu l-am putut verifica acum`,
    skipped: (n) => `Am verificat doar primele 10 linkuri; ${n} au rămas pe dinafară.`,
    ambiguous: (name) => `Nu știu exact care „${name}” e cel din postare:`,
    guess: "Presupunere, postarea nu dă un nume:",
    reply: (l) => `Răspunde: instalează ${l} · chat ${l} · detalii ${l}`,
    replyGuess: (l) => `Pentru presupuneri: detalii ${l} · confirm ${l}`,
    skill: "skill",
    skills: (n) => `${n} skilluri`,
    repo: "repo",
    updated: "actualizat",
    risks: {
      archived: "repo arhivat",
      stale: "neactualizat de peste un an",
      few_stars: "sub 50 de stele",
      scripts: "conține scripturi executabile",
      hooks: "conține hook-uri sau skilluri care pot rula singure comenzi",
      suspicious_text: "instrucțiuni suspecte în skill",
      incomplete_scan: "prea mare, verificat doar parțial",
    },
    noRisks: "Niciun semn de risc găsit automat. Nu e un audit.",
    noCaption: "Postarea nu are descriere, iar video nu primesc. Trimite-mi numele sau linkul GitHub, dacă îl vezi.",
    nothingFound: "Nu am găsit repo-uri în descriere. Trimite-mi numele sau linkul GitHub, dacă îl ai.",
    commentKeyword: (w) => `Creatorul nu a scris repo-ul în descriere. Comentează „${w}” la postare, apoi lipește aici linkul primit.`,
    needsAi: "Descrierea nu are linkuri GitHub, iar căutarea după nume cere GEMINI_API_KEY în .env.",
    onlyGitHub: "Pot folosi doar linkuri GitHub și documente Google Docs publice. Deschide linkul și trimite-mi repo-ul de acolo, dacă are unul.",
    docPrivate: "Documentul nu e public sau e gol, deci nu l-am putut citi.",
    promptFound: "Documentul nu are repo-uri GitHub. Dacă e un prompt, îl pot salva ca skill:",
    promptSuspicious: "conține instrucțiuni suspecte",
    replySave: (l, n) => `salvează ${l} → /${n}`,
    saved: (n) => `✓ Salvat în Claude Code. Pornește doar când scrii /${n}. Citește-l înainte, e text de pe internet.`,
    noList: "Nu am o listă activă. Dă-mi întâi share la o postare.",
    oldList: "Comanda a fost trimisă înainte de ultima listă, așa că nu am executat-o. Verifică lista și trimite din nou.",
    unknownLabel: (l) => `Nu există ${l} în ultima listă.`,
    chooseSkill: (l, r, g) => `${r} are mai multe skilluri. Alege unul, de exemplu: ${g ? "confirm" : "instalează"} ${l}.1`,
    noSkill: (l, r) => `${r} nu este un skill, deci nu îl instalez automat. Încearcă: chat ${l}`,
    confirmGuess: (l, r) => `${r} e doar o presupunere. Verifică cu „detalii ${l}”, apoi scrie: confirm ${l}`,
    installed: (s, sha, a) => `✓ Instalat ${s} (commit ${sha}) pentru ${a}.`,
    alreadyInstalled: (s) => `${s} există deja pe PC, deci nu l-am suprascris.`,
    installFailed: (s) => `✗ Instalarea ${s} a eșuat. Detaliile sunt în terminal.`,
    chatOpened: (r) => `Am cerut deschiderea unui chat despre ${r} pe PC. Apasă Enter acolo ca să pornească.`,
    chatMissing: "Claude Code CLI nu e pregătit pe PC. Instalează-l, rulează „claude” și trimite-i un mesaj, apoi încearcă din nou.",
    failed: "Nu am putut termina din cauza unei erori. Încearcă din nou puțin mai târziu.",
    interrupted: (c) => `„${c}” a fost întreruptă de o repornire. Nu am reluat-o; verifică pe PC înainte să o trimiți din nou.`,
    paired: "Gata, contul tău e asociat. Răspund doar ție.",
    evidence: "Din postare",
  },
  en: {
    help: "Share a reel or post with me, or paste a GitHub or Google Docs link.\n\nCommands:\ninstall 1\nchat 1\ndetails 1\nconfirm 1a (for guesses)\nsave 1 (for prompts)",
    found: (n) => (n === 1 ? "Found 1 repo:" : `Found ${n} repos:`),
    notOnGitHub: (name) => `✗ ${name}: not found on GitHub`,
    notChecked: (name) => `✗ ${name}: I could not check it now`,
    skipped: (n) => `I only checked the first 10 links; ${n} were left out.`,
    ambiguous: (name) => `Not sure which "${name}" the post means:`,
    guess: "Guesses, the post gives no name:",
    reply: (l) => `Reply: install ${l} · chat ${l} · details ${l}`,
    replyGuess: (l) => `For guesses: details ${l} · confirm ${l}`,
    skill: "skill",
    skills: (n) => `${n} skills`,
    repo: "repo",
    updated: "updated",
    risks: {
      archived: "archived repo",
      stale: "not updated for over a year",
      few_stars: "under 50 stars",
      scripts: "contains executable scripts",
      hooks: "contains hooks or skills that can run commands on their own",
      suspicious_text: "suspicious instructions in a skill",
      incomplete_scan: "too large, only partly checked",
    },
    noRisks: "No automatic warning signs. This is not an audit.",
    noCaption: "The post has no caption, and I don't receive the video. Send me the name or GitHub link if you can see it.",
    nothingFound: "I found no repos in the caption. Send me the name or GitHub link if you have it.",
    commentKeyword: (w) => `The creator didn't put the repo in the caption. Comment "${w}" on the post, then paste the link you get here.`,
    needsAi: "The caption has no GitHub links, and searching by name needs GEMINI_API_KEY in .env.",
    onlyGitHub: "I can only use GitHub links and public Google Docs. Open the link and send me the repo from there, if it has one.",
    docPrivate: "The document isn't public or is empty, so I couldn't read it.",
    promptFound: "The document has no GitHub repos. If it's a prompt, I can save it as a skill:",
    promptSuspicious: "contains suspicious instructions",
    replySave: (l, n) => `save ${l} → /${n}`,
    saved: (n) => `✓ Saved in Claude Code. It only starts when you type /${n}. Read it first, it's text from the internet.`,
    noList: "I have no active list. Share a post with me first.",
    oldList: "That command was sent before the latest list, so I didn't run it. Check the list and send it again.",
    unknownLabel: (l) => `There is no ${l} in the latest list.`,
    chooseSkill: (l, r, g) => `${r} has several skills. Pick one, for example: ${g ? "confirm" : "install"} ${l}.1`,
    noSkill: (l, r) => `${r} is not a skill, so I won't install it automatically. Try: chat ${l}`,
    confirmGuess: (l, r) => `${r} is only a guess. Check "details ${l}", then send: confirm ${l}`,
    installed: (s, sha, a) => `✓ Installed ${s} (commit ${sha}) for ${a}.`,
    alreadyInstalled: (s) => `${s} is already on the PC, so I didn't overwrite it.`,
    installFailed: (s) => `✗ Installing ${s} failed. Details are in the terminal.`,
    chatOpened: (r) => `I asked the PC to open a chat about ${r}. Press Enter there to start it.`,
    chatMissing: 'Claude Code CLI isn\'t ready on the PC. Install it, run "claude" and send it a message, then try again.',
    failed: "I couldn't finish because of an error. Try again a little later.",
    interrupted: (c) => `"${c}" was interrupted by a restart. I didn't run it again; check the PC before resending it.`,
    paired: "Done, your account is paired. I only answer you.",
    evidence: "From the post",
  },
};

/** Splits on line breaks where possible and never inside a character. */
export function splitMessage(text: string, maxBytes = 1000): string[] {
  const parts: string[] = [];
  let rest = text;
  while (Buffer.byteLength(rest) > maxBytes) {
    let bytes = 0;
    let end = 0;
    for (const char of rest) {
      bytes += Buffer.byteLength(char);
      if (bytes > maxBytes) break;
      end += char.length;
    }
    const newline = rest.lastIndexOf("\n", end);
    parts.push(rest.slice(0, newline > 0 ? newline : end));
    rest = rest.slice(newline > 0 ? newline + 1 : end);
  }
  if (rest) parts.push(rest);
  return parts;
}

export function toEntries(candidates: Candidate[]): ListEntry[] {
  return candidates.filter((c) => c.status !== "not_found" && c.status !== "failed").flatMap((c, i): ListEntry[] =>
    c.status === "verified"
      ? [{ label: `${i + 1}`, repo: c.repo, evidence: c.evidence, guess: false }]
      : c.options.map((repo, j) => ({ label: `${i + 1}${"abc"[j]}`, repo, evidence: c.evidence, guess: c.status === "suggested" })));
}

function ago(date: string, lang: Lang, now: Date): string {
  const days = Math.min(0, Math.round((Date.parse(date) - now.getTime()) / 86_400_000));
  const format = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (days > -60) return format.format(days, "day");
  return days > -730 ? format.format(Math.round(days / 30), "month") : format.format(Math.round(days / 365), "year");
}

export function shorten(text: string, max: number): string {
  const chars = [...text.replace(/\s+/g, " ").trim()];
  return chars.length <= max ? chars.join("") : max < 1 ? "" : chars.slice(0, max - 1).join("") + "…";
}

function describe(label: string, repo: RepoInfo, lang: Lang, now: Date): string {
  const t = texts[lang];
  const kind = repo.skills.length === 0 ? t.repo : repo.skills.length === 1 ? t.skill : t.skills(repo.skills.length);
  const stars = repo.stars < 1000 ? `${repo.stars}` : `${(repo.stars / 1000).toFixed(1)}k`;
  const lines = [`${label}. ${repo.fullName} · ${kind} · ${stars}★ · ${t.updated} ${ago(repo.pushedAt, lang, now)}`];
  if (repo.description) lines.push(shorten(repo.description, 140));
  if (repo.risks.length) lines.push(`⚠ ${repo.risks.map((risk) => t.risks[risk]).join("; ")}`);
  return lines.join("\n");
}

export function formatList(candidates: Candidate[], lang: Lang, now: Date): string {
  const t = texts[lang];
  const entries = toEntries(candidates);
  const blocks: string[] = [];
  const certain = candidates.filter((c) => c.status === "verified").length;
  if (certain) blocks.push(t.found(certain));
  let next = 0;
  for (const c of candidates) {
    if (c.status === "not_found" || c.status === "failed") {
      blocks.push((c.status === "failed" ? t.notChecked : t.notOnGitHub)(shorten(c.name, 80)));
      continue;
    }
    if (c.status !== "verified") blocks.push(c.status === "suggested" ? t.guess : t.ambiguous(shorten(c.name, 80)));
    const count = c.status === "verified" ? 1 : c.options.length;
    for (const entry of entries.slice(next, next + count)) blocks.push(describe(entry.label, entry.repo, lang, now));
    next += count;
  }
  const sure = entries.find((e) => !e.guess);
  const guess = entries.find((e) => e.guess);
  if (sure) blocks.push(t.reply(sure.label));
  if (guess) blocks.push(t.replyGuess(guess.label));
  return blocks.join("\n\n");
}

export function formatDetails(entry: ListEntry, lang: Lang): string {
  const t = texts[lang];
  const { repo, label } = entry;
  const lines = [`${repo.fullName}\nhttps://github.com/${repo.fullName}/tree/${repo.sha}`];
  if (repo.description) lines.push(shorten(repo.description, 300));
  if (repo.skills.length) lines.push(repo.skills.map((s, i) => (repo.skills.length > 1 ? `${label}.${i + 1} ${s.name}` : s.name)).join("\n"));
  lines.push(repo.risks.length ? repo.risks.map((risk) => `⚠ ${t.risks[risk]}`).join("\n") : t.noRisks);
  if (entry.evidence) lines.push(`${t.evidence}: "${shorten(entry.evidence, 200)}"`);
  return lines.join("\n\n");
}

export function formatPrompts(prompts: Prompt[], lang: Lang): string {
  const t = texts[lang];
  return [t.promptFound, ...prompts.map(({ label, name, title, url, text }) => [
    `${label}. ${shorten(title, 80)}`,
    shorten(text.slice(title.length), 300),
    url,
    ...(isSuspicious(text) ? [`⚠ ${t.promptSuspicious}`] : []),
    t.replySave(label, name),
  ].filter(Boolean).join("\n"))].join("\n\n");
}
