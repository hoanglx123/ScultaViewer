import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { setupAssistant } from '../../web/ai/assistant.js';

test('editor scopes context, checks local build, rejects stale responses and supports undo', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const { window } = new JSDOM(html, { url: 'https://sculta.local/' });
  let request, worker;
  window.ScultaAI = {
    request(id, origin, token, action, body) {
      request = { id, action, ...JSON.parse(body) };
    },
  };
  Object.assign(globalThis, {
    window, document: window.document, localStorage: window.localStorage, Option: window.Option,
    Worker: class {
      postMessage() { worker = this; }
      terminate() {}
    },
  });
  const el = id => document.getElementById(id);
  const source = el('source');
  const before = source.value;
  const code = 'cube=box(1,1,1)';
  const answer = () => window.scultaEvent(request.id, 'data', JSON.stringify({ answer: 'Done', code }));
  const built = () => worker.onmessage({ data: { bytes: new ArrayBuffer(16) } });
  setupAssistant();
  el('ai-host').value = 'https://example.org';
  el('ai-token').value = 'x'.repeat(32);
  el('ai-prompt').value = 'Make a cube';
  el('ai-send').click();
  assert.equal(request.source, '');
  answer();
  assert.equal(el('proposal').hidden, true);
  built();
  assert.equal(el('proposal').hidden, false);
  assert.equal(source.value, before);
  el('ai-apply').click();
  assert.equal(source.value, code);
  el('undo-ai').click();
  assert.equal(source.value, before);
  el('ai-include').checked = true;
  el('ai-prompt').value = 'Change it';
  el('ai-send').click();
  assert.equal(request.source, before);
  source.value = 'newer edit';
  source.dispatchEvent(new window.Event('input'));
  answer();
  built();
  assert.equal(el('proposal').hidden, true);
  assert.equal(source.value, 'newer edit');
  el('ai-prompt').value = 'Stop';
  el('ai-send').click();
  const id = request.id;
  el('ai-stop').click();
  assert.equal(request.action, 'cancel');
  window.scultaEvent(id, 'data', JSON.stringify({ answer: 'Late' }));
  assert.doesNotMatch(el('ai-history').textContent, /Late/);
  window.close();
});
