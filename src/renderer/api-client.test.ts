import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTerminalFrames, readApiResult } from './api-client.ts';

test('工作台的 JSON 错误原样交给界面', () => {
  assert.throws(() => readApiResult(400, '{"ok":false,"error":"找不到这个会话"}'), /找不到这个会话/);
  assert.equal(readApiResult<{ tid: string }>(200, '{"ok":true,"data":{"tid":"t1"}}').tid, 't1');
});

test('裸的 413 给出可读提示，而不是 JSON 解析失败', () => {
  assert.throws(() => readApiResult(413, 'length limit exceeded'), /请求体过大 \(413\)/);
  assert.throws(() => readApiResult(413, ''), /请求体过大 \(413\)/);
  assert.throws(
    () => readApiResult(413, '{"ok":false,"error":"请求体过大"}'),
    /请求体过大/,
  );
});

test('其他非 JSON 失败保留状态码', () => {
  assert.throws(() => readApiResult(502, '<html>bad gateway</html>'), /bad gateway/);
  assert.throws(() => readApiResult(500, ''), /请求失败 \(500\)/);
});

test('二进制终端帧按会话拆分为原始字节，忽略截断尾帧', () => {
  const encoder = new TextEncoder();
  const makeFrame = (id: string, payload: Uint8Array) => {
    const idBytes = encoder.encode(id);
    const out = new Uint8Array(2 + idBytes.length + 4 + payload.length);
    out[0] = 1;
    out[1] = idBytes.length;
    out.set(idBytes, 2);
    const lenPos = 2 + idBytes.length;
    out[lenPos] = (payload.length >>> 24) & 0xff;
    out[lenPos + 1] = (payload.length >>> 16) & 0xff;
    out[lenPos + 2] = (payload.length >>> 8) & 0xff;
    out[lenPos + 3] = payload.length & 0xff;
    out.set(payload, lenPos + 4);
    return out;
  };
  const first = makeFrame('session-a', encoder.encode('hello '));
  const second = makeFrame('session-b', encoder.encode('世界'));
  const merged = new Uint8Array(first.length + second.length + 5);
  merged.set(first, 0);
  merged.set(second, first.length);
  merged.set([1, 3, 65], first.length + second.length);
  const chunks: Array<[string, string]> = [];
  parseTerminalFrames(merged.buffer, (id, data) => chunks.push([id, new TextDecoder().decode(data)]));
  assert.deepEqual(chunks, [['session-a', 'hello '], ['session-b', '世界']]);
});
