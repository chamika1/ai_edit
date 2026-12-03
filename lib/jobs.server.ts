import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';

interface ResultFile {
  folder: string;
  path: string;
  mime: string;
  name: string;
}

type State =
  | { status: 'queued' | 'running'; label: string }
  | { status: 'complete'; label: string; result?: unknown; file?: ResultFile }
  | { status: 'failed'; label: string; error: string };

const host = globalThis as typeof globalThis & { editorJobQueue?: { records: Map<string, State>; running: number; waiting: (() => void)[] } };
const queue: NonNullable<typeof host.editorJobQueue> = host.editorJobQueue ??= { records: new Map(), running: 0, waiting: [] };

export function getJob(id: string) { return queue.records.get(id); }

export function startJob(label: string, task: () => Promise<{ result?: unknown; file?: ResultFile }>) {
  if (queue.waiting.length >= 8) throw new Error('The editor job queue is full.');
  const id = randomUUID();
  queue.records.set(id, { status: 'queued', label });
  queue.waiting.push(() => void run());
  drain();
  return id;

  async function run() {
    queue.records.set(id, { status: 'running', label });
    queue.running++;
    try {
      const result = await task();
      queue.records.set(id, { status: 'complete', label, ...result });
    } catch (error) {
      queue.records.set(id, { status: 'failed', label, error: error instanceof Error ? error.message : 'Job failed.' });
    } finally {
      queue.running--;
      drain();
      const timer = setTimeout(() => {
        const job = queue.records.get(id);
        queue.records.delete(id);
        if (job?.status === 'complete' && job.file) void rm(job.file.folder, { recursive: true, force: true }).catch(() => undefined);
      }, 2 * 60 * 60_000);
      timer.unref();
    }
  }
}

function drain() {
  while (queue.running < 2 && queue.waiting.length) queue.waiting.shift()?.();
}
