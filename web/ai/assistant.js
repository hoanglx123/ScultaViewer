import { maxFileBytes } from '../models.js';
import { preview } from './preview.js';

const el = id => document.getElementById(id);
const ai = name => el(`ai-${name}`);

function changes(before, after) {
  const a = before.split('\n'), b = after.split('\n');
  let start = 0, end = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return [`From line ${start + 1}:`, ...a.slice(start, a.length - end).map(x => `− ${x}`),
    ...b.slice(start, b.length - end).map(x => `+ ${x}`)].join('\n');
}

export function setupAssistant() {
  const source = el('source'), status = ai('status'), token = ai('token'), host = ai('host');
  const history = ai('history'), provider = ai('provider'), model = ai('model');
  let sequence = 0, revision = 0, active, proposal, undo, worker, timer;
  const message = text => { status.textContent = text; };
  host.value = localStorage.getItem('aiServer') || '';
  function busy(value) {
    for (const key of ['connection','provider','model','models','send','fix','clear','include'])
      ai(key).disabled = value;
    ai('stop').hidden = !value;
    if (!value) ai('verify').hidden = true;
  }
  function discard() {
    proposal = null;
    el('proposal').hidden = true;
    ai('image').removeAttribute('src');
    ai('diff').textContent = ai('report').textContent = '';
  }
  function finish() {
    worker?.terminate();
    worker = active = null;
    clearTimeout(timer);
    busy(false);
  }
  function stop() {
    if (!active) return;
    if (!worker) window.ScultaAI.request(0, active.origin, token.value.trim(), 'cancel', '{}');
    finish();
    message('Cancelled.');
  }
  function reset() {
    stop();
    discard();
    revision++;
    undo = null;
    el('undo-ai').hidden = true;
    ai('prompt').value = history.textContent = status.textContent = '';
  }
  function changed() {
    revision++;
    if (proposal) {
      message('Script changed. Request a new proposal.');
      discard();
    }
    undo = null;
    el('undo-ai').hidden = true;
    el('script-status').textContent = '';
  }
  function request(action, payload = {}) {
    if (active) return;
    const origin = host.value.trim().replace(/\/$/, '');
    if (!window.ScultaAI) return message('AI connections require the Android app.');
    if (!origin || !token.value.trim()) return message('Enter a trusted server and your server token.');
    localStorage.setItem('aiServer', origin);
    active = { id: ++sequence, origin, revision, before: source.value, prompt: payload.prompt };
    busy(true);
    message('Connecting…');
    window.ScultaAI.request(active.id, origin, token.value.trim(), action,
      JSON.stringify({ ...payload, provider: provider.value, model: model.value }));
  }
  function offer(data) {
    const run = active;
    message('Checking the script on this device…');
    worker = new Worker(new URL('./build-worker.js', import.meta.url), { type: 'module' });
    timer = setTimeout(() => { finish(); message('Local build timed out.'); }, 20000);
    worker.onerror = () => { finish(); message('Local validation worker failed.'); };
    worker.onmessage = ({ data: result }) => {
      if (active !== run) return;
      finish();
      if (result.error) return message(`Local build failed: ${result.error}`);
      if (revision !== run.revision) return message('Script changed. Request a new proposal.');
      proposal = { before: run.before, code: data.code, bytes: result.bytes };
      ai('diff').textContent = changes(run.before, data.code);
      ai('report').textContent = data.report;
      ai('image').hidden = !data.png;
      if (data.png) ai('image').src = `data:image/png;base64,${data.png}`;
      el('proposal').hidden = false;
      message('Built locally. Review the dimensions and lint report before applying.');
    };
    worker.postMessage({ code: data.code, maxBytes: maxFileBytes });
  }
  window.scultaEvent = (id, type, value) => {
    if (active?.id !== id || worker) return;
    if (type === 'end') return finish();
    if (type === 'error') { finish(); return message(value); }
    try {
      const data = JSON.parse(value);
      if (data.error || data.progress) message(data.error || data.progress);
      if (data.device) {
        message(`Enter ${data.device} at github.com/login/device, then return here.`);
        ai('verify').hidden = false;
      }
      if (data.models) {
        model.replaceChildren(new Option('Automatic', ''), ...data.models.map(m => new Option(m, m)));
        message(`${data.models.length} models found.`);
      }
      if (data.tokens) {
        active.usage = `${data.tokens} tokens${data.estimatedUSD ? ` · ~$${data.estimatedUSD.toFixed(4)}` : ''}`;
        message(`Generating… ${active.usage}`);
      }
      if (data.answer) {
        history.textContent = `${history.textContent}\nYou: ${active.prompt}\n\nSculta: ${data.answer}\n${active.usage || ''}\n`.slice(-12000);
        history.scrollTop = history.scrollHeight;
        if (ai('prompt').value.trim() === active.prompt) ai('prompt').value = '';
        message('Reply received.');
        if (data.code) offer(data);
      }
    } catch {
      finish();
      message('Could not process the server response.');
    }
  };
  el('ask-ai').onclick = () => {
    el('assistant').hidden = !el('assistant').hidden;
    if (!el('assistant').hidden) el('assistant').scrollIntoView();
  };
  host.oninput = () => { token.value = ''; reset(); };
  token.oninput = () => {
    history.textContent = status.textContent = '';
    discard();
  };
  provider.onchange = () => {
    reset();
    model.replaceChildren(new Option('Automatic', ''));
  };
  for (const action of ['health','login','logout','models']) ai(action).onclick = () => request(action);
  ai('verify').onclick = () => window.ScultaAI.github();
  ai('stop').onclick = stop;
  ai('clear').onclick = reset;
  el('editor').addEventListener('close', stop);
  source.addEventListener('input', changed);
  ai('fix').onclick = () => {
    ai('include').checked = true;
    ai('prompt').value = 'Diagnose and fix the build, preserving the intended geometry.';
    ai('prompt').focus();
    message('Review the context selection, then send.');
  };
  ai('send').onclick = () => {
    const prompt = ai('prompt').value.trim();
    if (!prompt) return message('Enter a message first.');
    const include = ai('include').checked;
    discard();
    request('chat', { prompt, history: history.textContent, source: include ? source.value : '',
      diagnostics: include ? el('script-status').textContent.slice(0, 4000) : '' });
  };
  ai('reject').onclick = () => { discard(); message('Proposal discarded.'); };
  ai('preview').onclick = () => preview(proposal.bytes).catch(error => message(error.message));
  ai('apply').onclick = () => {
    if (proposal.before !== source.value) return changed();
    const before = source.value;
    source.value = proposal.code;
    discard();
    changed();
    undo = before;
    el('undo-ai').hidden = false;
    source.focus();
    message('Applied. Build model to update the main viewer.');
  };
  el('undo-ai').onclick = () => {
    if (undo === null) return;
    source.value = undo;
    changed();
    message('Previous script restored.');
  };
  return { reset };
}
