import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import OpenAI from 'openai';
import { generate, type Emit } from './specialist.ts';
import { version, withSculta } from './sculta.ts';
import { copilot, githubAgent, openaiAgent } from './providers.ts';

type Account = {
  key?: string; github?: string; expires?: number; active?: AbortController;
  next: number;
};
const users = new Map<string, Account>();
for (const [name, token] of Object.entries(process.env)) {
  if (!name.startsWith('SCULTA_TOKEN_')) continue;
  if (!token || !/^[\w-]{32,128}$/.test(token) || users.has(token))
    throw Error('Use unique 32–128 character server tokens.');
  users.set(token, { key: process.env['OPENAI_KEY_' + name.slice('SCULTA_TOKEN_'.length)], next: 0 });
}
if (!users.size) throw Error('Set SCULTA_TOKEN_1 before starting.');

async function login(user: Account, signal: AbortSignal, emit: Emit) {
  const client_id = process.env.GITHUB_CLIENT_ID;
  if (!client_id) return emit({ error: 'GitHub sign-in is disabled on this server.' });
  async function post(path: string, params: Record<string, string>) {
    const res = await fetch(`https://github.com/login/${path}`, {
      method: 'POST', body: new URLSearchParams(params), headers: { Accept: 'application/json' }, signal,
    });
    if (!res.ok) throw Error('GitHub unavailable');
    return await res.json() as Record<string, string>;
  }
  const device = await post('device/code', { client_id });
  if (!device.device_code) return emit({ error: 'Check GitHub device flow settings.' });
  emit({ device: device.user_code });
  let interval = Number(device.interval) || 5;
  while (!signal.aborted) {
    await wait(interval * 1000, undefined, { signal });
    const result = await post('oauth/access_token', {
      client_id, device_code: device.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    });
    if (result.access_token) {
      user.github = result.access_token;
      user.expires = Date.now() + Math.min(Number(result.expires_in) || 28800, 28800) * 1000;
      return emit({ progress: 'GitHub connected.' });
    }
    if (result.error === 'slow_down') interval += 5;
    else if (result.error !== 'authorization_pending') return emit({ error: 'GitHub sign-in expired or denied.' });
  }
}

async function serve(req: IncomingMessage, res: ServerResponse) {
  const user = users.get(req.headers.authorization?.match(/^Bearer ([\w-]+)$/)?.[1] ?? '');
  if (!user) return res.writeHead(401).end();
  if (req.method !== 'POST') return res.writeHead(405).end();
  const route = req.url;
  if (!['/v1/chat','/v1/health','/v1/models','/v1/login','/v1/logout','/v1/cancel'].includes(route ?? ''))
    return res.writeHead(404).end();
  if (route === '/v1/cancel') {
    user.active?.abort();
    return res.writeHead(204).end();
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > 640 * 1024) return res.writeHead(413).end();
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString()); }
  catch { return res.writeHead(400).end(); }
  if (!body || typeof body !== 'object') return res.writeHead(400).end();
  if (user.active || Date.now() < user.next) return res.writeHead(429).end();
  user.next = Date.now() + 500;
  if ((user.expires ?? 0) <= Date.now()) user.github = undefined;
  const controller = new AbortController();
  user.active = controller;
  const { signal } = controller;
  res.on('close', () => controller.abort());
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  const emit: Emit = data => { if (!res.destroyed) res.write(`data: ${JSON.stringify(data)}\n\n`); };
  const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 10000);
  const timeout = setTimeout(() => controller.abort(), route === '/v1/login' ? 900000 : 180000);
  try {
    if (route === '/v1/logout') {
      user.github = undefined;
      return emit({ progress: 'GitHub disconnected.' });
    }
    if (route === '/v1/login') return await login(user, signal, emit);
    if (route === '/v1/health') {
      await withSculta(signal, async () => emit({ progress: `Sculta MCP ${version} ready. OpenAI: ${user.key ? 'configured' : 'disabled'}. GitHub: ${user.github ? 'connected' : 'signed out'}.` }));
      return;
    }
    const { provider, model = '', prompt, source = '', history = '', diagnostics = '' } = body;
    if (!['copilot','openai'].includes(provider) || typeof model !== 'string' || !/^[\w.:-]{0,120}$/.test(model))
      return emit({ error: 'Invalid provider or model.' });
    const github = provider === 'copilot';
    const key = github ? user.github : user.key;
    if (!key) return emit({ error: github ? 'Sign in with GitHub first.' : 'Configure your OpenAI key on the server.' });
    if (route === '/v1/models') {
      const models = github
        ? await copilot(key, signal, async client => (await client.listModels()).map(m => m.id))
        : (await new OpenAI({ apiKey: key }).models.list({ signal })).data.map(m => m.id)
          .filter(id => /^(gpt-|o[134])/.test(id) && !/audio|image|realtime|tts|transcribe|search/.test(id));
      return emit({ models });
    }
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000 ||
        typeof source !== 'string' || Buffer.byteLength(source) > 262144 ||
        typeof history !== 'string' || history.length > 12000 ||
        typeof diagnostics !== 'string' || diagnostics.length > 4000)
      return emit({ error: 'Invalid request or script too large.' });
    const context = JSON.stringify({ history, currentScript: source, diagnostics, request: prompt });
    emit({ progress: 'Starting Sculta specialist…' });
    const agent = github ? githubAgent(key, context, model, signal) : openaiAgent(key, context, model, signal, emit);
    await generate(agent, signal, emit);
  } catch (error) {
    const status = error instanceof OpenAI.APIError ? error.status : undefined;
    emit({ error: signal.aborted ? 'Request cancelled or timed out.' :
      status === 429 ? 'OpenAI quota or rate limit reached.' :
      `Request failed${status ? ` (${status})` : ''}. Check credentials, model access, usage limits and server availability.` });
  } finally {
    clearInterval(heartbeat);
    clearTimeout(timeout);
    user.active = undefined;
    res.end();
  }
}

export const server = createServer({ requestTimeout: 30000 }, (req, res) => {
  serve(req, res).catch(() => res.destroy());
}).listen(Number(process.env.PORT ?? 8787), process.env.HOST ?? '127.0.0.1');
