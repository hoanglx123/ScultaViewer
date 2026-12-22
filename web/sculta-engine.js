let engine;

export async function buildScript(source, maxBytes) {
  if (new TextEncoder().encode(source).length > 256 * 1024) throw Error('Script is larger than 256 KiB.');
  if (!engine) {
    const [{ loadSculta }, { default: wasmUrl }] = await Promise.all([
      import('sculta-3d/edge'), import('sculta-3d/sculta.wasm?url'),
    ]);
    engine = await loadSculta(fetch(wasmUrl));
  }
  const session = engine.createSession();
  try {
    const result = session.eval(source, { strict: true });
    if (!result.ok) throw Error(result.text);
    const bytes = Uint8Array.from(session.exportSceneBytes('glb'));
    if (bytes.length > maxBytes) throw Error('Generated model is larger than 32 MiB.');
    return { bytes: bytes.buffer, text: result.text };
  } finally {
    session.free();
  }
}
