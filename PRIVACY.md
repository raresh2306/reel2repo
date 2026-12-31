# Privacy

reel2repo is self-hosted. This page covers what the software does for friends who were invited to someone's bot. The person who runs that bot is responsible for your data; contact them with any question.

## What the bot keeps

- your Instagram account ID for this bot, and the name the owner gave you in the invite
- your latest list of repos, with short quotes from the post, for up to 24 hours
- how many posts you sent today
- if you connect a computer: a hash of its key, and installs until they finish or expire (at most 15 minutes)

If you write to a bot without an invite, it answers once and doesn't store or analyze your message. It keeps a hash of your account ID so it doesn't answer again.

Messages are stored only until they are handled. Hashes of recent message IDs are kept so nothing is handled twice. The log contains no names, account IDs or message texts of friends.

The data is stored on the computer that runs the bot. A computer you connect keeps the bot's address and its key in `.reel2repo` in your user folder until the connection is ended.

## Who else sees it

- **The person who runs the bot** can read your conversation with it in Instagram.
- **Meta** delivers the messages.
- **Google Gemini** may receive captions without GitHub links and texts you send. On Google's free tier they may be used to improve its products.
- **GitHub** and **skills.sh** receive the names or keywords that are searched for, and **Google Docs** or **Notion** is contacted when you paste a link to a document there. None of them receives your account ID.

## Delete your data

Send `delete my data` or `șterge datele mele` to the bot. It deletes everything it keeps about you and stops handling your messages. If you write again later, you may get the one automatic reply for accounts without an invite. The Instagram conversation itself stays; you can delete it in Instagram.
