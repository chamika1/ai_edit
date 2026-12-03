import { spawn } from 'node:child_process';

const bytesPerSecond = 32000;

export async function* audioWindows(file: string, seconds: number) {
  const worker = spawn('ffmpeg', ['-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe', '-i', file,
    '-map', '0:a:0', '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'],
  { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  const finished = new Promise<number | null>((resolve) => {
    worker.once('error', () => resolve(1));
    worker.once('close', resolve);
  });
  let pending: Buffer = Buffer.alloc(0);
  let consumed = 0;
  const step = seconds * bytesPerSecond;
  const overlap = 2 * bytesPerSecond;

  try {
    for await (const chunk of worker.stdout) {
      pending = Buffer.concat([pending, chunk as Buffer]);
      while (pending.length >= step + overlap) {
        yield window(pending.subarray(0, step + overlap), false);
        pending = pending.subarray(step);
        consumed += step;
      }
    }
    if (await finished !== 0) throw new Error('FFmpeg could not decode source audio.');
    if (pending.length) yield window(pending, true);
  } finally {
    if (worker.exitCode === null) worker.kill();
  }

  function window(data: Buffer, final: boolean) {
    const start = consumed / bytesPerSecond;
    return {
      data, start, left: start + (consumed ? 1 : 0),
      right: start + data.length / bytesPerSecond - (final ? 0 : 1),
    };
  }
}

export function pcmWave(data: Buffer) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(data.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(bytesPerSecond, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
