# AI proxy (Cloudflare Workers, free plan)

1. `cd webapp/worker && npx wrangler login`
2. Edit `wrangler.toml`: put the participant site origin in `ALLOWED_ORIGINS` and an OpenAI model name in `MODEL` (list the names your key can use with `curl https://api.openai.com/v1/models -H "Authorization: Bearer $KEY"`).
3. `npx wrangler secret put OPENAI_API_KEY` (paste the OpenAI key; it is never stored in git).
4. `npx wrangler deploy` → note the `https://...workers.dev` URL.
5. In `webapp/`, create `.env.production` with `VITE_AI_PROXY_URL=<that URL>`, then `npm run build` and deploy hosting.

If the proxy is missing, slow (>12 s) or fails, the site falls back to the rule-based replies and records `ai_source = rules`.
Set a spending limit on the API key in the provider console before collecting data.

## Access protection (server side)
Every request must carry the participant's Firebase login token (`Authorization: Bearer …`). The Worker forwards that token to Firestore and reads the caller's own participant record; Firestore security rules verify the token and ownership. A record exists only if the person gave consent while the study was open, and the call is allowed only while its `status` is `rounds` (during a discussion). Anything else gets 401 and OpenAI is never called. Origin/CORS is only a second layer, because `curl` can fake it. Per-participant limit: 12 calls per minute. Tested in `tests/worker-auth.test.ts`.

## Safe test sequence (test Worker only)
1. `npx wrangler deploy --env test` (works without any secret; calls fail with 401/500 until a key is set)
2. `npx wrangler secret put OPENAI_API_KEY --env test`
3. Build the site locally with `VITE_AI_PROXY_URL=<test worker url>` and run it on `localhost:4173`; temporarily set the data phase to `pilot` and open recruitment, run test chats, then delete the test participants and close recruitment again.
