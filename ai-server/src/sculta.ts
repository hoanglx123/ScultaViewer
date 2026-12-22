import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const executable = fileURLToPath(new URL('../node_modules/sculta-3d/bin/sculta-mcp.mjs', import.meta.url));
export const version = '0.4.6';

export function safeCode(code: unknown): code is string {
  // The npm MCP wrapper preloads local assets even before parsing the script.
  return typeof code === 'string' && Buffer.byteLength(code) <= 262144 &&
    !/\b(load|import|load_scene|load_solid)\s*\(/i.test(code);
}

export async function withSculta<T>(signal: AbortSignal, run: (worker: Worker) => Promise<T>) {
  signal.throwIfAborted();
  const dir = await mkdtemp(join(tmpdir(), 'sculta-'));
  const client = new Client({ name: 'sculta-editor', version: '1' });
  const transport = new StdioClientTransport({
    command: process.execPath, args: ['--max-old-space-size=192', executable],
    cwd: dir, env: { HOME: dir }, stderr: 'ignore',
  });
  const abort = () => { void client.close().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    await client.connect(transport, { timeout: 8000, signal });
    if (client.getServerVersion()?.version !== version) throw Error('Sculta version mismatch');
    const { tools } = await client.listTools();
    const spec = tools.find(t => t.name === 'eval')?.description;
    if (!spec || !['inspect', 'tx', 'export'].every(name => tools.some(t => t.name === name)))
      throw Error('Missing MCP tools');
    async function call(name: string, args: Record<string, unknown>) {
      signal.throwIfAborted();
      const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 15000, signal });
      if (!Array.isArray(result.content)) throw Error('Invalid MCP response');
      const text = result.content.filter(x => x.type === 'text').map(x => x.text).join('\n');
      return { ok: !result.isError && !/^ERR/m.test(text), text: text.slice(0, 12000),
        png: result.content.find(x => x.type === 'image')?.data as string | undefined };
    }
    return await run({
      spec,
      evaluate: async code => {
        if (!safeCode(code)) return { ok: false, text: 'Use a standalone script under 256 KiB without asset loads.' };
        return call('eval', { code, strict: true });
      },
      inspect: ({ part, topic, lint }) => call('inspect', { part, topic, lint }),
      tx: ({ action, tag }) => call('tx', { action, tag }),
      preview: () => call('export', { path: 'preview.png', scene: true, size: 512, view: 'iso' }),
    });
  } finally {
    signal.removeEventListener('abort', abort);
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
}

type Result = { ok: boolean; text: string; png?: string };
export interface Worker {
  spec: string;
  evaluate(code: string): Promise<Result>;
  inspect(args: Record<string, unknown>): Promise<Result>;
  tx(args: Record<string, unknown>): Promise<Result>;
  preview(): Promise<Result>;
}
