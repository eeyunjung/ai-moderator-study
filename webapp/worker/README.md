# AI proxy (Cloudflare Workers, free plan)

1. `cd webapp/worker && npx wrangler login`
2. Edit `wrangler.toml`: put the participant site origin in `ALLOWED_ORIGINS` and an OpenAI model name in `MODEL` (list the names your key can use with `curl https://api.openai.com/v1/models -H "Authorization: Bearer $KEY"`).
3. `npx wrangler secret put OPENAI_API_KEY` (paste the OpenAI key; it is never stored in git).
4. `npx wrangler deploy` → note the `https://...workers.dev` URL.
5. In `webapp/`, create `.env.production` with `VITE_AI_PROXY_URL=<that URL>`, then `npm run build` and deploy hosting.

If the proxy is missing, slow (>12 s) or fails, the site falls back to the rule-based replies and records `ai_source = rules`.
Set a spending limit on the API key in the provider console before collecting data.
