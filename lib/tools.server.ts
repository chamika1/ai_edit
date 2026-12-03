import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const exec = promisify(execFile);

export function runTool(binary: string, args: string[], timeout = 60_000) {
  return exec(binary, args, { timeout, maxBuffer: 12 * 1024 * 1024 });
}

export function runPython(script: string, args: string[], timeout = 120_000) {
  const local = resolve('.venv/bin/python');
  return runTool(process.env.EDITOR_PYTHON || (existsSync(local) ? local : 'python3'),
    [resolve('scripts', script), ...args], timeout);
}

export function providerError(response: Response, label: string) {
  if (response.status === 401 || response.status === 403) return new Error(`${label} rejected the configured API credential.`);
  if (response.status === 429) return new Error(`${label} rate limit or quota reached. Try again later.`);
  return new Error(`${label} returned HTTP ${response.status}.`);
}

export async function readJson(request: Request, limit = 2_000_000) {
  if (request.headers.get('sec-fetch-site') === 'cross-site' || !request.headers.get('content-type')?.startsWith('application/json')) {
    throw new Error('Use an editor JSON request.');
  }
  if (!request.body) throw new Error('Missing request body.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > limit) {
        await reader.cancel();
        throw new Error('Request is too large.');
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}
