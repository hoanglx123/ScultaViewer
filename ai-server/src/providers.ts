import OpenAI from 'openai';
import { CopilotClient, RuntimeConnection, defineTool } from '@microsoft/copilot-sdk';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tools, type Agent, type Emit } from './specialist.ts';

export async function copilot<T>(token: string, signal: AbortSignal, run: (client: CopilotClient) => Promise<T>) {
  const dir = await mkdtemp(join(tmpdir(), 'copilot-'));
  const client = new CopilotClient({
    mode: 'empty', github: { token, useLoggedInUser: false },
    runtime: RuntimeConnection.forSpawnedStdio({
      baseDirectory: dir, workingDirectory: dir, env: { PATH: process.env.PATH, HOME: dir },
    }),
  });
  const abort = () => { void client.forceStop().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    signal.throwIfAborted();
    await client.start();
    return await run(client);
  } finally {
    signal.removeEventListener('abort', abort);
    await client.stop().catch(abort);
    await rm(dir, { recursive: true, force: true });
  }
}

export function githubAgent(token: string, prompt: string, model: string, signal: AbortSignal): Agent {
  return (system, call) => copilot(token, signal, async client => {
    const definitions = tools.map(t => defineTool<Record<string, string>>(t.name, {
      description: t.description, parameters: t.parameters, skipPermission: true,
      handler: args => call(t.name, args),
    }));
    const session = await client.createSession({
      model: model || undefined,
      systemMessage: { mode: 'replace', content: system },
      tools: { definitions, availableTools: ['custom:*'] },
      inference: { allowMultipleToolCalls: false },
      permissions: { onRequest: () => ({ kind: 'denied-interactively-by-user' }) },
    });
    return (await session.sendAndWait({ prompt }, 175000))?.data.content ?? '';
  });
}

export function openaiAgent(key: string, prompt: string, model: string, signal: AbortSignal, emit: Emit): Agent {
  const api = new OpenAI({ apiKey: key, maxRetries: 0 });
  return async (system, call) => {
    const input: OpenAI.Responses.ResponseInput = [{ role: 'user', content: prompt }];
    let tokens = 0, cost = 0;
    for (;;) {
      const response = await api.responses.create({
        model: model || process.env.OPENAI_MODEL || 'gpt-4.1-mini', instructions: system,
        input, store: false, parallel_tool_calls: false, include: ['reasoning.encrypted_content'],
        tools: tools.map(t => ({ ...t, type: 'function', strict: false })),
      }, { signal });
      tokens += response.usage?.total_tokens ?? 0;
      const inputRate = Number(process.env.OPENAI_INPUT_PER_MILLION);
      const outputRate = Number(process.env.OPENAI_OUTPUT_PER_MILLION);
      if (response.usage && inputRate > 0 && outputRate > 0 &&
          (!model || model === process.env.OPENAI_MODEL)) {
        cost += (response.usage.input_tokens * inputRate + response.usage.output_tokens * outputRate) / 1e6;
      }
      emit({ tokens, estimatedUSD: cost > 0 ? cost : undefined });
      if (response.status !== 'completed') throw Error('Incomplete provider response');
      input.push(...response.output.filter(x => x.type === 'message' || x.type === 'reasoning' || x.type === 'function_call'));
      const calls = response.output.filter(x => x.type === 'function_call');
      if (!calls.length) return response.output_text;
      for (const request of calls) {
        const output = await call(request.name, JSON.parse(request.arguments));
        input.push({ type: 'function_call_output', call_id: request.call_id, output });
      }
    }
  };
}
