import { buildScript } from '../sculta-engine.js';

self.onmessage = async ({ data }) => {
  try {
    const result = await buildScript(data.code, data.maxBytes);
    self.postMessage(result, [result.bytes]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
