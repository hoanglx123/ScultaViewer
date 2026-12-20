const get = id => document.getElementById(id);
const storageKey = 'sculta.servers';
const listingLimit = 2 * 1024 * 1024;

export function serverUrl(text) {
  const url = new URL(text.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Enter a folder URL without credentials, query or fragment.');
  }
  if (url.protocol === 'http:' && !/^(?:localhost|\[::1\]|(?:10|127)\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(url.hostname)) {
    throw new Error('Use HTTPS or enter the server’s private IP address for HTTP.');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

export function parseListing(html, base) {
  // Template content is inert: only read anchor attributes, never mount the server's markup.
  const template = document.createElement('template');
  template.innerHTML = html;
  const entries = new Map();
  for (const link of template.content.querySelectorAll('a[href]')) {
    try {
      const url = new URL(link.getAttribute('href'), base);
      if (url.origin !== base.origin || url.username || url.password || url.search || url.hash
          || !url.pathname.startsWith(base.pathname)) continue;
      const folder = url.pathname.endsWith('/');
      const name = decodeURIComponent(url.pathname.slice(base.pathname.length).replace(/\/$/, ''));
      if (!name || /[/\\\x00-\x1f]/.test(name)) continue;
      if (!folder && !/\.(glb|stl|obj|3mf)$/i.test(name)) continue;
      entries.set(url.href, { name, url, folder });
    } catch {
      // Skip malformed links without discarding the other files.
    }
  }
  return [...entries.values()].sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name));
}

async function download(url, limit, signal) {
  const response = await fetch(`/remote?url=${encodeURIComponent(url.href)}`, {
    signal, headers: { 'X-Sculta': '1' }, cache: 'no-store',
  });
  if (!response.ok) {
    const messages = {
      400: 'Unsupported server address.', 409: 'Use the final folder address. Redirects are disabled.',
      413: 'File exceeds 32 MiB.', 502: 'Cannot reach server. Check Wi-Fi, address and certificate.',
      504: 'Server timed out.',
    };
    throw new Error(messages[response.status] || `Server returned HTTP ${response.status}.`);
  }
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error(`Download exceeds ${limit / 1048576} MiB.`);
    }
    chunks.push(value);
  }
  return new Blob(chunks).arrayBuffer();
}

export function setupServers(openModel, maxFileBytes) {
  const dialog = get('library');
  const address = get('address');
  const status = get('server-status');
  const list = get('entries');
  let root, current, pending;
  let saved = JSON.parse(localStorage.getItem(storageKey) || '[]');

  function start(message) {
    pending?.abort();
    pending = new AbortController();
    status.textContent = message;
    return pending.signal;
  }

  function button(label, action) {
    const node = document.createElement('button');
    node.textContent = label;
    node.onclick = action;
    return node;
  }

  function renderSaved() {
    get('saved').replaceChildren(...saved.map(value => {
      const row = document.createElement('div');
      row.append(button(value, () => connect(value)), button('Forget', () => {
        saved = saved.filter(item => item !== value);
        localStorage.setItem(storageKey, JSON.stringify(saved));
        if (address.value === value) address.value = '';
        if (root?.href === value) reset();
        renderSaved();
      }));
      return row;
    }));
  }

  function reset() {
    pending?.abort();
    root = current = null;
    list.replaceChildren();
    get('folder').hidden = true;
    status.textContent = '';
  }

  function connect(value) {
    reset();
    address.value = value;
    try {
      const url = serverUrl(value);
      address.value = url.href;
      browse(url, url);
    } catch (error) {
      status.textContent = error.message;
    }
  }

  async function browse(url, base) {
    const signal = start('Reading folder…');
    try {
      const data = await download(url, listingLimit, signal);
      if (signal.aborted) return;
      const entries = parseListing(new TextDecoder().decode(data), url);
      current = url;
      root = base;
      get('location').textContent = url.href;
      get('folder').hidden = false;
      get('up').disabled = url.href === base.href;
      list.replaceChildren(...entries.map(entry => entry.folder
        ? button(`📁 ${entry.name}/`, () => browse(entry.url, base))
        : button(entry.name, () => select(entry))));
      status.textContent = entries.length ? 'Choose a folder or model.' : 'No GLB, STL, OBJ or 3MF links found. Check that directory listing is enabled.';
      if (!saved.includes(base.href)) {
        saved.unshift(base.href);
        localStorage.setItem(storageKey, JSON.stringify(saved));
        renderSaved();
      }
    } catch (error) {
      if (!signal.aborted) status.textContent = error.message;
    }
  }

  async function select(entry) {
    const signal = start(`Opening ${entry.name}…`);
    try {
      const bytes = await download(entry.url, maxFileBytes, signal);
      if (signal.aborted) return;
      await openModel(bytes, entry.name, signal);
      if (!signal.aborted) {
        status.textContent = 'Choose a folder or model.';
        dialog.close();
      }
    } catch (error) {
      if (!signal.aborted) status.textContent = error.message;
    }
  }

  get('servers').onclick = () => dialog.showModal();
  dialog.onclose = () => {
    if (dialog.open) return;
    pending?.abort();
    status.textContent = '';
  };
  get('connect').onsubmit = event => {
    event.preventDefault();
    connect(address.value);
  };
  get('up').onclick = () => browse(new URL('../', current), root);
  get('refresh').onclick = () => browse(current, root);
  renderSaved();
}
