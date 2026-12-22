import test from 'node:test';
import assert from 'node:assert/strict';
import { withSculta, safeCode } from '../src/sculta.ts';
import { examples, generate } from '../src/specialist.ts';

test('all specialist examples build in clean scenes', async () => {
  for (const code of Object.values(examples)) {
    await withSculta(AbortSignal.timeout(15000), async worker => {
      const result = await worker.evaluate(code);
      assert.ok(result.ok, result.text);
      assert.match(result.text, /WT=ok/);
    });
  }
});

test('MCP workers isolate state, inspect dimensions and roll back', async () => {
  const signal = AbortSignal.timeout(20000);
  await withSculta(signal, async a => {
    const body = await a.evaluate('units("mm")\nplate=box(60,35,6) | cut(cyl(8,20))');
    assert.match(body.text, /WT=ok.*size=\[60.00,35.00,6.00\]/);
    assert.ok((await a.tx({ action: 'checkpoint', tag: 'plate' })).ok);
    assert.ok((await a.evaluate('top=box(1,2,3)')).ok);
    assert.ok((await a.tx({ action: 'rollback', tag: 'plate' })).ok);
    assert.doesNotMatch((await a.inspect({})).text, /- top:/);
    await withSculta(signal, async b => {
      assert.equal((await b.evaluate('copy=plate')).ok, false);
    });
    assert.match((await a.inspect({ topic: 'scene' })).text, /Scene Graph/);
  });
});

test('agent repairs a scratch dependency, submits a standalone assembly and renders PNG', async () => {
  const events: Record<string, unknown>[] = [];
  const code = 'units("mm")\nbase=box(40,30,5,z0=0)\npin=cyl(2,10,z0=5)';
  await generate(async (system, call) => {
    assert.match(system, /box\(/);
    assert.match(await call('lookup_command', { query: 'box' }), /box\(sx/);
    await call('sculta_eval', { code: 'width=40' });
    assert.match(await call('submit_model', { code: 'base=box(width,30,5)' }), /failed/);
    assert.match(await call('submit_model', { code }), /parts=2/);
    return 'Ready';
  }, AbortSignal.timeout(20000), event => events.push(event));
  const result = events.at(-1)!;
  assert.equal(result.code, code);
  assert.match(String(result.report), /CONTACT/);
  assert.match(String(result.png), /^iVBOR/);
});

test('reject file loads, oversized input and cancelled requests', async () => {
  for (const code of ['load("x")', 'import (file="x")', 'load_scene("x")', 'a'.repeat(262145)]) {
    assert.equal(safeCode(code), false);
  }
  await assert.rejects(withSculta(AbortSignal.abort(), async () => assert.fail()), /abort/i);
});
