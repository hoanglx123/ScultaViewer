import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';

test('HTTP auth, health and streamed generation through a simulated OpenAI Responses API', async t => {
  const token = randomBytes(32).toString('hex');
  process.env.SCULTA_TOKEN_TEST = token;
  process.env.SCULTA_TOKEN_SECOND = randomBytes(32).toString('hex');
  process.env.OPENAI_KEY_TEST = 'unit-test';
  process.env.PORT = '0';
  process.env.HOST = '127.0.0.1';
  const { server } = await import('../src/server.ts');
  t.after(() => server.close());
  if (!server.listening) await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const origin = `http://127.0.0.1:${addr.port}/v1/`;
  const request = (route: string, key: string) => fetch(origin + route, {
    method: 'POST', headers: { Authorization: `Bearer ${key}` },
    body: JSON.stringify({ provider: 'openai', prompt: 'Make a cube' }),
  });
  assert.equal((await request('health', 'invalid')).status, 401);
  assert.match(await (await request('health', process.env.SCULTA_TOKEN_SECOND)).text(), /Sculta MCP 0.4.6 ready/);
  const realFetch = globalThis.fetch;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (String(url).startsWith(origin)) return realFetch(url, init);
    assert.match(String(url), /\/responses$/);
    const payload = JSON.parse(String(init.body));
    assert.equal(payload.store, false);
    if (++calls === 2) assert.match(payload.input.at(-1).output, /WT=ok/);
    return Response.json({
      id: 'resp_test', object: 'response', status: 'completed', usage: { total_tokens: 42 },
      output: calls === 1 ? [{ type: 'function_call', name: 'submit_model', call_id: 'one',
        arguments: JSON.stringify({ code: 'cube=box(1,1,1)' }) }]
        : [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done' }] }],
    });
  });
  const response = await request('chat', token);
  assert.match(response.headers.get('content-type')!, /event-stream/);
  const events = await response.text();
  assert.match(events, /"tokens":84/);
  assert.match(events, /"answer":"Done"/);
  assert.match(events, /"code":"cube=box/);
  assert.ok(!events.includes(token));
});
