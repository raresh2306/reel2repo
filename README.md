<div align="center">

<img src="assets/logo.svg" width="140" alt="">

# reel2repo

**You saved 200 AI reels. You opened 0.**<br>Send the reel to your own Instagram bot. Get the GitHub repos behind it.

<p>
  <a href="https://github.com/raresh2306/reel2repo/actions/workflows/tests.yml"><img src="https://img.shields.io/github/actions/workflow/status/raresh2306/reel2repo/tests.yml?branch=main&amp;label=tests&amp;logo=github" alt="Tests"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-22.20%2B-5FA04E?logo=nodedotjs&amp;logoColor=white" alt="Node.js 22.20+"></a>
  <a href="tsconfig.json"><img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript"></a>
  <a href="https://code.claude.com/docs/en/skills"><img src="https://img.shields.io/badge/Claude_Code-skills-D97757?logo=claude&amp;logoColor=white" alt="Claude Code skills"></a>
  <a href="https://www.instagram.com/reel2repo"><img src="https://img.shields.io/badge/Instagram-@reel2repo-E4405F?logo=instagram&amp;logoColor=white" alt="Instagram @reel2repo"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-C9F24E" alt="License: MIT"></a>
</p>

[What it finds](#what-it-can-find) · [Setup](#setup) · [Commands](#commands) · [Friends](#friends) · [Security](#security-and-privacy)

<br>

<img src="assets/demo.gif" width="49%" alt="Demo chat: a reel is sent to the bot, which replies with two repos and warns that one has few stars and contains executable scripts. After the reply 'install 1', the skill is installed for Claude Code.">
<img src="assets/cat.gif" width="49%" alt="A cat hacking on a laptop">

<sub>Left: an example conversation with made-up repos. Right: the bot at work. GIF by PERFECTL00P.</sub>

</div>

## How it works

| 1. Share | 2. Check | 3. Reply |
|---|---|---|
| Send a reel or post like "5 repos you need" to your bot in a DM. | It finds the repos with at least 250 stars, checks them on GitHub and points out warning signs. | `install 1` adds the skill, `chat 1` opens a Claude Code chat, `details 1` tells you more. |

You run it on your own computer with your own Instagram account and keys. It answers only you and the friends you invite; anyone else gets one automatic reply with a link to this repo.

## What it can find

| In the caption | Result |
|---|---|
| GitHub links | Checked on GitHub and listed |
| Only tool names | Found with Gemini, then confirmed on GitHub. Needs `GEMINI_API_KEY` |
| Only "comment LINK" | The bot asks you to comment yourself and paste the link you receive: GitHub, or a public Google Docs document or Notion page |

You can also send just the name of a skill, like `frontend-design` or `find caveman`. The bot looks for it on GitHub and in the [skills.sh](https://skills.sh) catalog, which also covers skills inside bigger repos.

Meta sends the caption, not the video, so repos that are only shown or spoken in a reel can't be found.

## Setup

You need Node.js 22.20 or newer, [Git](https://git-scm.com), a separate Instagram professional account for the bot, a Meta developer account and [Tailscale](https://tailscale.com) with Funnel enabled.

1. **Install:** `npm ci`, then copy `.env.example` to `.env`. Put any long random text in `WEBHOOK_VERIFY_TOKEN`.
2. **Create the Meta app** at [developers.facebook.com/apps](https://developers.facebook.com/apps) with the use case *Manage messaging & content on Instagram*. Connect a business portfolio and add the bot's Instagram account to it.
3. **Add the tester role:** App roles > Roles > Add People > Instagram Tester. Accept it from the bot account at [instagram.com/accounts/manage_access](https://www.instagram.com/accounts/manage_access/).
4. **Generate the token:** in *API setup with Unified login*, create a configuration and keep only `instagram_basic` and `instagram_manage_messages`. Add the account, generate a token and save it as `IG_ACCESS_TOKEN`.
5. **Copy the app secret** from App settings > Basic to `META_APP_SECRET`.
6. **Allow message access** in the bot's Instagram app: Settings > Messages and story replies > Message controls > Connected tools.
7. **Start the bot** with `npm start`. It prints the webhook address and a pairing code.
8. **Configure the webhook** in the Meta dashboard with that address and your verify token, then subscribe to `messages`. A new Funnel address can take a few minutes to work.
9. **Pair:** send the code to the bot from your personal account. A code lasts ten minutes; the terminal shows a new one when it changes. To pair another account later, stop the bot and delete `data/state.json`.

### Keep it running on Windows

```powershell
powershell -ExecutionPolicy Bypass -File scripts/autostart.ps1
```

The bot then starts at every sign-in without a window, and again within about two minutes if it stops. Its log is `data/bot.log`, which also shows how long each answer took. Add `-Remove` to undo this. Keep Tailscale connected; the bot can't answer while the computer sleeps.

`chat` also needs the Claude Code CLI. Run `claude` and send it one message first, so it registers its links.

## Commands

| English | Romanian | |
|---|---|---|
| `install 1`, `install 1.2` | `instalează 1` | Install a skill |
| `install all`, `install all 1` | `instalează tot`, `instalează tot 1` | Install every skill in a repo, up to 20 |
| `confirm 1a` | `confirm 1a` | Install from a guess |
| `chat 1` | `chat 1` | Open a prepared Claude Code chat; you press Enter |
| `details 1` | `detalii 1` | Link, skills and warning signs |
| `save 1` | `salvează 1` | Save a prompt from a Google Docs document or Notion page as a Claude Code skill |
| `help` | `ajutor` | |

## Friends

You can let up to 10 friends use your bot without a setup of their own.

| English | Romanian | |
|---|---|---|
| `invite Ana` | `invită Ana` | Get a one-time code that Ana sends to the bot within 24 hours |
| `friends` | `prieteni` | List your friends |
| `remove 1` | `scoate 1` | End their access and delete their data |
| `connect` | `conectează` | For friends: connect their own computer, so `install 1` installs there |
| `disconnect` | `deconectează` | For friends: end that connection |
| `delete my data` | `șterge datele mele` | For friends: delete their data and leave |

Friends can never install or open anything on your computer. `install 1` sends them a command to run on their own, or installs directly on a computer they connected. Each friend can send 15 posts a day, 40 for all friends together. Set `GITHUB_TOKEN` before you invite anyone, because the default GitHub limit is shared.

<details>
<summary><b>Installing on a friend's computer</b></summary>

After `connect`, the friend runs the command they receive and keeps the window open. They need Node.js 22.20 or newer, Git and Claude Code. To start it again later, without a new code:

```
npx --yes github:raresh2306/reel2repo
```

- The program calls your bot over HTTPS; the friend opens no port. The command contains your bot's public address.
- It accepts only a GitHub repo, a full commit and a skill name, checks them again, and never replaces an existing skill.
- An install that isn't picked up within ten minutes is cancelled.
- **Whoever controls your bot can ask connected computers to install skills.** With `--ask` at the end, the program asks for approval each time.
- If you don't use Tailscale Funnel, set `PUBLIC_URL` to your bot's public HTTPS address.

</details>

You can read your friends' messages in the bot's Instagram account, and the bot tells them so. See [PRIVACY.md](PRIVACY.md). Meta delivered messages from an account without an app role in our test, but its documentation doesn't promise this.

Replies are in Romanian by default. Set `BOT_LANG=en` for English.

## Security and privacy

- Skills are instructions and code from strangers. The warning signs are simple checks, **not an audit**. Read a skill before you install it.
- Nothing is installed on your computer without your own command. The bot installs the exact commit it listed and never replaces an existing skill.
- Saved prompts are text from strangers. They start only when you type their `/name`, and never replace an existing skill.
- The bot opens links only when you or a friend paste them, over HTTPS and never on your local network. On sites other than Google Docs and Notion it only follows redirects.
- The `skills` CLI runs with telemetry off, which also turns off its online security lookup.
- Funnel makes the webhook port public while the bot runs. The bot accepts only messages signed by Meta.
- With Gemini enabled, captions without GitHub links and texts that aren't an exact skill name go to Google. On the free tier, Google may use them to improve its products.
- The names the bot searches for go to GitHub and skills.sh.
- Messages waiting to be handled and each person's latest list are stored unencrypted in `data/`. Lists are deleted after 24 hours.

## Limits

- The bot answers only while it runs. Meta retries missed messages for some time, but this is not guaranteed.
- Notion has no official way to read public pages without an account, so that part may stop working if Notion changes its site. Pages inside a page aren't opened.
- Only GitHub links and public Google Docs and Notion pages are supported: at most 10 repos from one post and 20 skills from one repo.
- Skills whose names contain spaces or unusual characters are not offered for install.
- When a caption contains GitHub links, tools mentioned only by name are not looked up.

## Development

`npm test` and `npm run typecheck`.

[reel2skill](https://github.com/lorenzomorselli2009-sudo/reel2skill) is a related project that analyses the videos themselves from the command line.

---

<div align="center">
<sub><a href="LICENSE">MIT licensed</a>. Not affiliated with Instagram, Meta, GitHub, Google, Anthropic or OpenAI.</sub>
</div>
