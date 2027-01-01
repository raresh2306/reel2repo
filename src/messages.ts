import { MAX_JOBS, type PcResult } from "./connect.ts";
import type { Candidate, Friend, Lang, ListEntry, Prompt, RepoInfo, Risk } from "./types.ts";
import { isSuspicious, MIN_STARS } from "./github.ts";

type Texts = {
  help: string;
  found: (count: number) => string;
  notOnGitHub: (name: string) => string;
  notChecked: (name: string) => string;
  skipped: (count: number) => string;
  ambiguous: (name: string) => string;
  guess: (name: string) => string;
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
  replyFriend: (label: string) => string;
  promptFriend: string;
  copy: (skill: string, command: string) => string;
  noSkillFriend: (repo: string) => string;
  ownerOnly: string;
  connectPc: (command: string) => string;
  connectOff: string;
  pcConnected: string;
  pcDisconnected: string;
  noPc: string;
  pcOffline: string;
  pcBusy: string;
  sentToPc: (skill: string) => string;
  pcResults: Record<PcResult, (skill: string) => string>;
  helpFriend: string;
  welcome: string;
  limit: string;
  forgotten: string;
  invited: (name: string, code: string) => string;
  friendsFull: string;
  noFriends: string;
  friends: string;
  removed: (name: string) => string;
  unknownFriend: (number: number) => string;
  noList: string;
  oldList: string;
  unknownLabel: (label: string) => string;
  chooseSkill: (label: string, repo: string, guess: boolean) => string;
  noSkill: (label: string, repo: string) => string;
  allOf: (label: string, guess: boolean) => string;
  orAll: (command: string) => string;
  whichAll: string;
  installingAll: (count: number) => string;
  notAll: (repo: string) => string;
  confirmGuess: (label: string, repo: string, all: boolean) => string;
  installed: (skill: string, sha: string, agents: string) => string;
  alreadyInstalled: (skill: string) => string;
  installFailed: (skill: string) => string;
  chatOpened: (repo: string) => string;
  chatMissing: string;
  working: string;
  failed: string;
  interrupted: (command: string) => string;
  paired: string;
  evidence: string;
};

const PRIVACY = "https://github.com/raresh2306/reel2repo/blob/main/PRIVACY.md";

/** The one automatic reply to accounts that weren't invited. English, because anyone can write. */
export const INVITE_ONLY = "Hi! This bot is invite-only for now. It's free and open source, so you can run your own: https://github.com/raresh2306/reel2repo\n\nGot an invite code? Send it here.\n\n(Automatic reply, sent once.)";

export const texts: Record<Lang, Texts> = {
  ro: {
    help: "Dă-mi share la un reel sau la o postare, ori lipește un link GitHub, Google Docs sau Notion. Poți să-mi scrii și doar numele unui skill, iar eu îl caut.\n\nComenzi:\ninstalează 1\ninstalează tot 1 (toate skillurile din repo)\nchat 1\ndetalii 1\nconfirm 1a (pentru presupuneri)\nsalvează 1 (pentru prompturi)\n\nPentru prieteni:\ninvită Ana\nprieteni\nscoate 1",
    found: (n) => (n === 1 ? "Am găsit 1 repo:" : `Am găsit ${n} repo-uri:`),
    notOnGitHub: (name) => `✗ ${name}: niciun repo pe GitHub cu minimum ${MIN_STARS} de stele`,
    notChecked: (name) => `✗ ${name}: nu l-am putut verifica acum`,
    skipped: (n) => `Am verificat doar primele 10 linkuri; ${n} au rămas pe dinafară.`,
    ambiguous: (name) => `Nu știu exact care „${name}” e cel din postare:`,
    guess: (name) => `Presupunere, n-am găsit exact „${name}”:`,
    reply: (l) => `Răspunde: instalează ${l} · chat ${l} · detalii ${l}`,
    replyGuess: (l) => `Pentru presupuneri: detalii ${l} · confirm ${l}`,
    skill: "skill",
    skills: (n) => `${n} skilluri`,
    repo: "repo",
    updated: "actualizat",
    risks: {
      archived: "repo arhivat",
      stale: "neactualizat de peste un an",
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
    onlyGitHub: "Pot folosi doar linkuri GitHub și pagini publice din Google Docs sau Notion. Deschide linkul și trimite-mi repo-ul de acolo, dacă are unul.",
    docPrivate: "Documentul nu e public sau e gol, deci nu l-am putut citi.",
    promptFound: "Documentul nu are repo-uri GitHub. Dacă e un prompt, îl pot salva ca skill:",
    promptSuspicious: "conține instrucțiuni suspecte",
    replySave: (l, n) => `salvează ${l} → /${n}`,
    saved: (n) => `✓ Salvat în Claude Code. Pornește doar când scrii /${n}. Citește-l înainte, e text de pe internet.`,
    replyFriend: (l) => `Răspunde: instalează ${l} · detalii ${l}`,
    promptFriend: "Documentul nu are repo-uri GitHub. Dacă e un prompt, îl poți copia de acolo:",
    copy: (s, c) => `Ca să instalezi ${s}, rulează pe PC-ul tău, într-un terminal (pe Windows, Command Prompt):\n\n${c}\n\nAi nevoie de Node.js 22.20+ și Git. Dacă ai deja un skill numit ${s}, poate fi înlocuit.`,
    noSkillFriend: (r) => `${r} nu este un skill, deci nu am o comandă de instalare. Urmează instrucțiunile de pe pagina lui.`,
    ownerOnly: "Comanda asta merge doar pentru cine rulează botul pe propriul PC.",
    connectPc: (c) => `Rulează pe PC-ul tău, într-un terminal (pe Windows, Command Prompt), în următoarele 10 minute:\n\n${c}\n\nLasă fereastra deschisă, apoi „instalează 1” instalează direct acolo. Ai nevoie de Node.js 22.20+, Git și Claude Code.\n\nCine administrează botul poate cere instalarea de skilluri pe acel PC, dar nu poate rula alte comenzi. Adaugă --ask la final ca să aprobi fiecare instalare.`,
    connectOff: "Conectarea unui PC nu e disponibilă la botul ăsta.",
    pcConnected: "✓ PC-ul tău e conectat. Dacă nu ai făcut tu asta, scrie: deconectează",
    pcDisconnected: "Gata, PC-ul nu mai e conectat.",
    noPc: "Nu ai niciun PC conectat.",
    pcOffline: "PC-ul tău conectat nu răspunde. Pornește programul de acolo și încearcă din nou, sau instalează manual:",
    pcBusy: `Ai deja ${MAX_JOBS} de instalări în așteptare, așa că restul nu au intrat. Încearcă din nou după ce se termină.`,
    sentToPc: (s) => `Am trimis ${s} la PC-ul tău. Îți scriu când e gata.`,
    pcResults: {
      installed: (s) => `✓ Instalat ${s} pe PC-ul tău, pentru Claude Code.`,
      exists: (s) => `${s} există deja pe PC-ul tău, deci nu l-am suprascris.`,
      failed: (s) => `✗ Instalarea ${s} a eșuat. Detaliile sunt în fereastra de pe PC.`,
      declined: (s) => `${s} nu a fost instalat, fiindcă nu a fost aprobat pe PC.`,
      expired: (s) => `PC-ul tău nu a preluat instalarea ${s} în 10 minute, așa că am anulat-o.`,
      unknown: (s) => `Nu știu dacă ${s} s-a instalat, legătura s-a întrerupt. Verifică pe PC.`,
    },
    helpFriend: "Dă-mi share la un reel sau la o postare, ori lipește un link GitHub, Google Docs sau Notion. Poți să-mi scrii și doar numele unui skill, iar eu îl caut.\n\nComenzi:\ninstalează 1\ninstalează tot 1 (toate skillurile din repo)\nconectează (ca să se instaleze direct pe PC-ul tău)\ndeconectează\ndetalii 1\nconfirm 1a (pentru presupuneri)\nșterge datele mele",
    welcome: `Bun venit! Dă-mi share la un reel despre tool-uri și îți trimit repo-urile GitHub din spatele lui.\n\nDe știut:\n- Cine administrează botul poate citi această conversație.\n- Păstrez ID-ul contului tău, numele din invitație, ultima listă (24 de ore) și câte postări ai trimis azi.\n- Descrierile fără linkuri GitHub și mesajele tale pot ajunge la Google Gemini, iar numele căutate la GitHub și skills.sh.\n- Scrie „șterge datele mele” ca să șterg tot și să ieși.\n\n${PRIVACY}\n\nPentru comenzi scrie: ajutor`,
    limit: "Gata pentru azi, am ajuns la limita de postări. Se resetează la miezul nopții.",
    forgotten: "Am șters tot ce păstram despre tine și nu îți mai răspund. Conversația rămâne în Instagram; o poți șterge de acolo. Ca să revii, ai nevoie de altă invitație.",
    invited: (n, c) => `Codul pentru ${n}: ${c}\n\nTrebuie să mi-l trimită în DM în următoarele 24 de ore. Merge o singură dată.`,
    friendsFull: "Ai ajuns la 10 prieteni, cu tot cu invitațiile nefolosite. Scoate pe cineva sau așteaptă să expire o invitație.",
    noFriends: "Nu ai invitat încă pe nimeni. Scrie, de exemplu: invită Ana",
    friends: "Prieteni:",
    removed: (n) => `Gata, ${n} nu mai are acces, iar datele au fost șterse.`,
    unknownFriend: (n) => `Nu există numărul ${n}. Vezi lista cu: prieteni`,
    noList: "Nu am o listă activă. Dă-mi întâi share la o postare.",
    oldList: "Comanda a fost trimisă înainte de ultima listă, așa că nu am executat-o. Verifică lista și trimite din nou.",
    unknownLabel: (l) => `Nu există ${l} în ultima listă.`,
    chooseSkill: (l, r, g) => `${r} are mai multe skilluri. Alege unul, de exemplu: ${g ? "confirm" : "instalează"} ${l}.1`,
    noSkill: (l, r) => `${r} nu este un skill, deci nu îl instalez automat. Încearcă: chat ${l}`,
    allOf: (l, g) => `${g ? "confirm" : "instalează"} tot ${l}`,
    orAll: (c) => `Sau toate odată: ${c}`,
    whichAll: "Din care repo să instalez tot?",
    installingAll: (n) => `Instalez ${n} skilluri, unul câte unul. Îți scriu când termin.`,
    notAll: (r) => `${r} e prea mare ca să-l verific complet, deci poate avea și alte skilluri.`,
    confirmGuess: (l, r, all) => `${r} e doar o presupunere. Verifică cu „detalii ${l}”, apoi scrie: confirm ${all ? "tot " : ""}${l}`,
    installed: (s, sha, a) => `✓ Instalat ${s} (commit ${sha}) pentru ${a}.`,
    alreadyInstalled: (s) => `${s} există deja pe PC, deci nu l-am suprascris.`,
    installFailed: (s) => `✗ Instalarea ${s} a eșuat. Detaliile sunt în terminal.`,
    chatOpened: (r) => `Am cerut deschiderea unui chat despre ${r} pe PC. Apasă Enter acolo ca să pornească.`,
    chatMissing: "Claude Code CLI nu e pregătit pe PC. Instalează-l, rulează „claude” și trimite-i un mesaj, apoi încearcă din nou.",
    working: "Caut, durează puțin…",
    failed: "Nu am putut termina din cauza unei erori. Încearcă din nou puțin mai târziu.",
    interrupted: (c) => `„${c}” a fost întreruptă de o repornire. Nu am reluat-o; verifică pe PC înainte să o trimiți din nou.`,
    paired: "Gata, contul tău e asociat. Răspund doar ție.",
    evidence: "Din postare",
  },
  en: {
    help: "Share a reel or post with me, or paste a GitHub, Google Docs or Notion link. You can also just send me the name of a skill and I'll look for it.\n\nCommands:\ninstall 1\ninstall all 1 (every skill in the repo)\nchat 1\ndetails 1\nconfirm 1a (for guesses)\nsave 1 (for prompts)\n\nFor friends:\ninvite Ana\nfriends\nremove 1",
    found: (n) => (n === 1 ? "Found 1 repo:" : `Found ${n} repos:`),
    notOnGitHub: (name) => `✗ ${name}: no GitHub repo with at least ${MIN_STARS} stars`,
    notChecked: (name) => `✗ ${name}: I could not check it now`,
    skipped: (n) => `I only checked the first 10 links; ${n} were left out.`,
    ambiguous: (name) => `Not sure which "${name}" the post means:`,
    guess: (name) => `Guesses, I found no exact "${name}":`,
    reply: (l) => `Reply: install ${l} · chat ${l} · details ${l}`,
    replyGuess: (l) => `For guesses: details ${l} · confirm ${l}`,
    skill: "skill",
    skills: (n) => `${n} skills`,
    repo: "repo",
    updated: "updated",
    risks: {
      archived: "archived repo",
      stale: "not updated for over a year",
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
    onlyGitHub: "I can only use GitHub links and public Google Docs or Notion pages. Open the link and send me the repo from there, if it has one.",
    docPrivate: "The document isn't public or is empty, so I couldn't read it.",
    promptFound: "The document has no GitHub repos. If it's a prompt, I can save it as a skill:",
    promptSuspicious: "contains suspicious instructions",
    replySave: (l, n) => `save ${l} → /${n}`,
    saved: (n) => `✓ Saved in Claude Code. It only starts when you type /${n}. Read it first, it's text from the internet.`,
    replyFriend: (l) => `Reply: install ${l} · details ${l}`,
    promptFriend: "The document has no GitHub repos. If it's a prompt, you can copy it from there:",
    copy: (s, c) => `To install ${s}, run this in a terminal on your own computer (Command Prompt on Windows):\n\n${c}\n\nYou need Node.js 22.20+ and Git. If you already have a skill called ${s}, it may be replaced.`,
    noSkillFriend: (r) => `${r} is not a skill, so I have no install command. Follow the instructions on its page.`,
    ownerOnly: "That command only works for the person who runs the bot on their own computer.",
    connectPc: (c) => `Run this in a terminal on your computer (Command Prompt on Windows) within 10 minutes:\n\n${c}\n\nKeep the window open, then "install 1" installs directly there. You need Node.js 22.20+, Git and Claude Code.\n\nWhoever runs this bot can ask for skills to be installed on that computer, but can't run other commands. Add --ask at the end to approve each install.`,
    connectOff: "This bot can't connect to computers.",
    pcConnected: "✓ Your computer is connected. If this wasn't you, send: disconnect",
    pcDisconnected: "Done, the computer is no longer connected.",
    noPc: "You have no connected computer.",
    pcOffline: "Your connected computer isn't answering. Start the program there and try again, or install by hand:",
    pcBusy: `You already have ${MAX_JOBS} installs waiting, so the rest were left out. Try again when they finish.`,
    sentToPc: (s) => `I sent ${s} to your computer. I'll tell you when it's done.`,
    pcResults: {
      installed: (s) => `✓ Installed ${s} on your computer for Claude Code.`,
      exists: (s) => `${s} is already on your computer, so it wasn't overwritten.`,
      failed: (s) => `✗ Installing ${s} failed. Details are in the window on your computer.`,
      declined: (s) => `${s} wasn't installed because it wasn't approved on the computer.`,
      expired: (s) => `Your computer didn't pick up ${s} within 10 minutes, so I cancelled the install.`,
      unknown: (s) => `I don't know whether ${s} was installed, the connection was lost. Check the computer.`,
    },
    helpFriend: "Share a reel or post with me, or paste a GitHub, Google Docs or Notion link. You can also just send me the name of a skill and I'll look for it.\n\nCommands:\ninstall 1\ninstall all 1 (every skill in the repo)\nconnect (to install directly on your computer)\ndisconnect\ndetails 1\nconfirm 1a (for guesses)\ndelete my data",
    welcome: `Welcome! Share a reel about tools and I'll send you the GitHub repos behind it.\n\nGood to know:\n- Whoever runs this bot can read this conversation.\n- I keep your account ID, the name on your invite, your latest list (24 hours) and how many posts you sent today.\n- Captions without GitHub links and your messages may go to Google Gemini, and the names searched for go to GitHub and skills.sh.\n- Send "delete my data" to erase everything and leave.\n\n${PRIVACY}\n\nFor commands, send: help`,
    limit: "That's all for today, the post limit is reached. It resets at midnight.",
    forgotten: "I deleted everything I kept about you and won't answer any more. The conversation stays in Instagram; you can delete it there. To come back you need a new invite.",
    invited: (n, c) => `Code for ${n}: ${c}\n\nThey have to send it to me in a DM within 24 hours. It works once.`,
    friendsFull: "You have reached 10 friends, including unused invites. Remove someone or wait for an invite to expire.",
    noFriends: "You haven't invited anyone yet. Send, for example: invite Ana",
    friends: "Friends:",
    removed: (n) => `Done, ${n} no longer has access and their data is deleted.`,
    unknownFriend: (n) => `There is no number ${n}. See the list with: friends`,
    noList: "I have no active list. Share a post with me first.",
    oldList: "That command was sent before the latest list, so I didn't run it. Check the list and send it again.",
    unknownLabel: (l) => `There is no ${l} in the latest list.`,
    chooseSkill: (l, r, g) => `${r} has several skills. Pick one, for example: ${g ? "confirm" : "install"} ${l}.1`,
    noSkill: (l, r) => `${r} is not a skill, so I won't install it automatically. Try: chat ${l}`,
    allOf: (l, g) => `${g ? "confirm" : "install"} all ${l}`,
    orAll: (c) => `Or all of them: ${c}`,
    whichAll: "Which repo should I install completely?",
    installingAll: (n) => `Installing ${n} skills, one at a time. I'll tell you when I'm done.`,
    notAll: (r) => `${r} is too large to check completely, so it may have other skills too.`,
    confirmGuess: (l, r, all) => `${r} is only a guess. Check "details ${l}", then send: confirm ${all ? "all " : ""}${l}`,
    installed: (s, sha, a) => `✓ Installed ${s} (commit ${sha}) for ${a}.`,
    alreadyInstalled: (s) => `${s} is already on the PC, so I didn't overwrite it.`,
    installFailed: (s) => `✗ Installing ${s} failed. Details are in the terminal.`,
    chatOpened: (r) => `I asked the PC to open a chat about ${r}. Press Enter there to start it.`,
    chatMissing: 'Claude Code CLI isn\'t ready on the PC. Install it, run "claude" and send it a message, then try again.',
    working: "Searching, this takes a moment…",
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
  const kind = repo.skills.length === 0 ? t.repo : repo.skills.length === 1 ? (repo.fullName.endsWith(`/${repo.skills[0]!.name}`) ? t.skill : `${t.skill} ${repo.skills[0]!.name}`) : t.skills(repo.skills.length);
  const stars = repo.stars < 1000 ? `${repo.stars}` : `${(repo.stars / 1000).toFixed(1)}k`;
  const lines = [`${label}. ${repo.fullName} · ${kind} · ${stars}★ · ${t.updated} ${ago(repo.pushedAt, lang, now)}`];
  if (repo.description) lines.push(shorten(repo.description, 140));
  if (repo.risks.length) lines.push(`⚠ ${repo.risks.map((risk) => t.risks[risk]).join("; ")}`);
  return lines.join("\n");
}

export function formatList(candidates: Candidate[], lang: Lang, now: Date, friend = false): string {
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
    if (c.status !== "verified") blocks.push((c.status === "suggested" ? t.guess : t.ambiguous)(shorten(c.name, 80)));
    const count = c.status === "verified" ? 1 : c.options.length;
    for (const entry of entries.slice(next, next + count)) blocks.push(describe(entry.label, entry.repo, lang, now));
    next += count;
  }
  const sure = entries.find((e) => !e.guess);
  const guess = entries.find((e) => e.guess);
  if (sure) blocks.push((friend ? t.replyFriend : t.reply)(sure.label));
  if (guess) blocks.push(t.replyGuess(guess.label));
  return blocks.join("\n\n");
}

export function formatDetails(entry: ListEntry, lang: Lang): string {
  const t = texts[lang];
  const { repo, label } = entry;
  const lines = [`${repo.fullName}\nhttps://github.com/${repo.fullName}/tree/${repo.sha}`];
  if (repo.description) lines.push(shorten(repo.description, 300));
  if (repo.skills.length) lines.push(repo.skills.map((s, i) => (repo.skills.length > 1 ? `${label}.${i + 1} ${s.name}` : s.name)).join("\n"));
  if (repo.skills.length > 1) lines.push(t.orAll(t.allOf(label, entry.guess)));
  lines.push(repo.risks.length ? repo.risks.map((risk) => `⚠ ${t.risks[risk]}`).join("\n") : t.noRisks);
  if (entry.evidence) lines.push(`${t.evidence}: "${shorten(entry.evidence, 200)}"`);
  return lines.join("\n\n");
}

export function formatFriends(friends: Friend[], lang: Lang): string {
  const t = texts[lang];
  return friends.length ? [t.friends, ...friends.map(({ number, name }) => `${number}. ${name}`)].join("\n") : t.noFriends;
}

export function formatPrompts(prompts: Prompt[], lang: Lang, friend = false): string {
  const t = texts[lang];
  return [friend ? t.promptFriend : t.promptFound, ...prompts.map(({ label, name, title, url, text }) => [
    `${label}. ${shorten(title, 80)}`,
    shorten(text.slice(title.length), 300),
    url,
    ...(isSuspicious(text) ? [`⚠ ${t.promptSuspicious}`] : []),
    friend ? "" : t.replySave(label, name),
  ].filter(Boolean).join("\n"))].join("\n\n");
}
