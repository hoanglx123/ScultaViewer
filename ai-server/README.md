# Sculta AI server

Run one instance for yourself or a small trusted group. Android uses HTTPS
except for `http://127.0.0.1:8787` when running the server on the same phone
in Termux. Only use that address while your own server is running.
The service runs Sculta MCP 0.4.6 as private stdio child
processes. No separate MCP installation or public MCP address is needed.

## Configure and start

From `ai-server/`, copy `.env.example` to `.env`, restrict it to your user
(`chmod 600 .env`), then configure:

1. Set `SCULTA_TOKEN_1` to a unique random secret (`openssl rand -hex 32`).
   This is the password to enter on Android. Anyone who has it can spend
   that user's provider quota. For more users repeat with suffixes `_2`, `_3`,
   etc. Never share tokens between users.
2. **OpenAI:** set `OPENAI_KEY_1` to the corresponding user's API key on the
   server. Choose a Responses API model supporting function calls. The model
   list filters common non-chat IDs; some listed models may lack tool support.
   Optional price settings estimate the default model's uncached token charges
   in USD. Actual provider billing may differ.
3. **GitHub Copilot:** register a GitHub OAuth app, enable device flow and set
   `GITHUB_CLIENT_ID`. Device authorization uses GitHub's verification page.
   No client secret is required. Users need Copilot access and their organization
   may need to approve the application. See [GitHub device flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow).
4. Configure at least one provider. Run `docker compose up -d --build`.
   Compose exposes only `127.0.0.1:8787`. Put a TLS reverse proxy on the same
   host with a trusted certificate, no response buffering and timeouts long
   enough for streaming. For example, a Caddyfile:

   ```caddy
   ai.example.com {
       reverse_proxy 127.0.0.1:8787 {
           flush_interval -1
       }
   }
   ```

Use a real hostname you control. Protect the service with network access
controls, rate limits and provider spending limits. Do not log credentials,
requests or responses at the proxy. Recreate the container after rotating
tokens. For local development use Node 22.12+ and `npm ci`, then
`node --env-file=.env --import tsx src/server.ts`. Run `npm run check` and
`npm test` independently of the APK build (install root packages for editor tests).

## Use on Android

Open **Sculta → AI specialist**. Enter the HTTPS origin without a path and the
server token, then **Test connection**. For Copilot, choose **Sign in with
GitHub**, open the verification page, enter the displayed code and return.
Select a provider and optionally **Load models**. Start with:

> Create a 60 × 35 × 6 mm mounting plate with a central 16 mm diameter hole.

Inspect the changes and dimensions, open **3D preview**, then **Apply script**
or **Reject**. Use **Build model** to replace the main view. **Undo AI edit**
restores the previous script until the next manual edit. For follow-up edits,
apply the proposal and select **Include current script** before sending.
**Fix build** prepares a repair request with diagnostics for review.

## Data and execution

- Each authenticated POST streams JSON events over SSE. Routes are `/v1/health`,
  `/v1/models`, `/v1/login`, `/v1/logout`, `/v1/chat`, and `/v1/cancel`.
  One active operation is allowed per token. Cancellation targets that operation.
- Chat history stays on the device in memory; the last 12,000 characters are
  included on subsequent turns. Clear chat to remove that context. Switching
  providers clears history. GitHub tokens stay in server memory up to eight
  hours or until logout/restart. Logout drops the local token; revoke the app
  on GitHub to invalidate authorization. OpenAI requests set `store: false`.
  Provider retention policies still apply.
- Each request gets a scratch worker. Each proposed script runs in another
  fresh worker with strict evaluation, lint, and a fixed PNG export. The service
  passes geometry reports back to the provider for review. Warnings can remain;
  check dimensions, fit and printability yourself. The backend sends tool
  progress and the final answer, with OpenAI token totals when available.
- Workers close after the request. A failed worker is replaced on the next
  request. The service limits chat to 180 seconds, 20 tool calls and four
  submissions. Android separately builds proposals in a time-limited Web Worker
  using the same WASM version, with a 256 KiB source and 32 MiB GLB limit.
- Copilot runs in empty mode with only custom tools enabled. The service
  blocks script asset imports and chooses the preview path. Temporary files
  are removed on normal cleanup. Resource limits apply to the whole container;
  subprocesses share its OS user. Use separate deployments for mutually
  untrusted users. This service is intended for private hosting.

## Verification before rollout

Test both accounts with a cube, a through-hole, a two-part enclosure and a
broken script. Check dimensions, part count and contact warnings. Change the
editor text while a response is pending, cancel a separate response, reject
a proposal and try an offline manual build. Verify that two server tokens
cannot access each other's GitHub login. After changing Sculta, update both
package locks and `src/sculta.ts` together and repeat these checks.
