# HDFC EMI Cancellation Mail Generator

This project creates a Telegram-gated website that:

- authenticates users with Telegram
- verifies whether they joined your Telegram channel or group
- checks the live Telegram member count against a global community goal
- unlocks the email generator only when the account is a member and the goal has been reached
- includes a share link so users can invite more people until the goal is reached
- generates a prefilled HDFC EMI cancellation email and opens the user's email client

## What is included

- A Node.js local dev server with no external runtime dependencies
- Vercel-compatible serverless API routes
- Telegram login flow using Telegram's current OIDC endpoints
- Telegram Bot API checks for `getChatMember` and `getChatMemberCount`
- A signed-cookie session flow
- A responsive frontend for the goal gate and email generator

## Setup

1. Copy `.env.example` to `.env`
2. Fill the Telegram values in `.env`
3. Start the app:

```bash
npm start
```

4. Open `http://localhost:3000`

## Vercel deployment

1. Push this repo to GitHub
2. Import the repo into Vercel
3. Add these environment variables in Vercel:

- `APP_URL`
- `SESSION_SECRET`
- `TELEGRAM_CLIENT_ID`
- `TELEGRAM_CLIENT_SECRET`
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_GROUP_CHAT_ID`
- `TELEGRAM_GROUP_URL`
- `TELEGRAM_BOT_USERNAME`
- `COMMUNITY_GOAL`
- `HDFC_EMAIL`

4. Set `APP_URL` to your real Vercel production URL or your custom domain
5. In `@BotFather`, update the Telegram login URLs to match that production domain and callback

## Required Telegram setup

### 1. Create a bot

Create a bot with `@BotFather`.

### 2. Configure Telegram Login

According to Telegram's official login docs, you need to register your allowed URLs in `@BotFather` and use the Client ID and Client Secret it provides.

Set these in `.env`:

- `TELEGRAM_CLIENT_ID`
- `TELEGRAM_CLIENT_SECRET`
- `APP_URL`

For local work, `APP_URL` should match your running site, for example `http://localhost:3000`.

### 3. Add the bot to your Telegram group

Set these in `.env`:

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_GROUP_CHAT_ID`
- `TELEGRAM_GROUP_URL`
- `TELEGRAM_BOT_USERNAME`

For reliable membership verification, Telegram's Bot API says `getChatMember` is only guaranteed to work if the bot is an administrator in the chat. Make the bot an admin in the group you want to check.

To read the live member count through `getChatMemberCount`, the same bot setup is required.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | Local port |
| `APP_URL` | Public base URL of the app |
| `SESSION_SECRET` | Cookie signing secret |
| `TELEGRAM_CLIENT_ID` | Telegram Login client id |
| `TELEGRAM_CLIENT_SECRET` | Telegram Login client secret |
| `TELEGRAM_BOT_TOKEN` | Bot API token |
| `TELEGRAM_GROUP_CHAT_ID` | Group username like `@yourgroupusername` or numeric chat id |
| `TELEGRAM_GROUP_URL` | Group invite / public URL |
| `TELEGRAM_BOT_USERNAME` | Your bot username |
| `COMMUNITY_GOAL` | Global Telegram member target required before anyone can unlock the generator |
| `HDFC_EMAIL` | Destination email, default `customerservices.cards@hdfcbank.com` |

## Important product note

The site should say that users are blocked from using **this generator**, not that they are blocked from cancelling EMI itself. The actual EMI cancellation request still goes to HDFC Bank, and users can contact the bank directly without this site.

## Official references used for this implementation

- Telegram Login: https://core.telegram.org/bots/telegram-login
- Telegram Login Widget archive: https://core.telegram.org/widgets/login
- Telegram Bot API: https://core.telegram.org/bots/api#getchatmember
- HDFC credit card support page: https://www.hdfcbank.com/personal/need-help/credit-card-customer-care
