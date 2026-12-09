# chat-telegram-notify

Edge Function that posts to Telegram when a visitor starts a support chat.

## Secrets (Supabase project for **dsvlogistics.my** only)

Project ref: `lkwaxaplmfgnfdlvtlto`  
Do **not** set these on the old `.live` project (`cklbctstjwuqizmncsfr`).

```bash
supabase secrets set \
  TELEGRAM_BOT_TOKEN="YOUR_BOT_TOKEN" \
  TELEGRAM_CHAT_ID="YOUR_CHAT_ID" \
  --project-ref lkwaxaplmfgnfdlvtlto

supabase functions deploy chat-telegram-notify \
  --project-ref lkwaxaplmfgnfdlvtlto
```

## Vercel alternative (preferred for .my)

The API also reads `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` from the
Vercel project that hosts **www.dsvlogistics.my**. Set them under that
project’s Production env only — not on a `.live` project.
