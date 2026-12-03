import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ffmpeg, mediaRoot } from './media.server';
import { FPS } from './project';
import { runPython, runTool } from './tools.server';
import { type FaceBox, seconds } from './studio';

export async function silence(file: string, threshold = -37) {
  const { stderr } = await runTool('ffmpeg', [
    '-nostdin', '-hide_banner', '-i', file, '-vn', '-af', `silencedetect=n=${threshold}dB:d=0.4`, '-f', 'null', '-',
  ]);
  let start = 0;
  const ranges: { start: number; end: number }[] = [];
  for (const match of stderr.matchAll(/silence_(start|end): ([\d.]+)/g)) {
    const frame = Math.round(Number(match[2]) * FPS);
    if (match[1] === 'start') start = frame;
    else if (frame > start) ranges.push({ start, end: frame });
  }
  return ranges;
}

export async function scenes(file: string) {
  const { stderr } = await runTool('ffmpeg', [
    '-nostdin', '-hide_banner', '-i', file, '-an', '-vf', "scale=320:-2,select='gt(scene,0.30)',showinfo", '-f', 'null', '-',
  ]);
  return [...stderr.matchAll(/pts_time:([\d.]+)/g)].slice(0, 150).map((match) => Math.round(Number(match[1]) * FPS));
}

export async function frameImages(file: string, frames: number[]) {
  const folder = await mkdtemp(join(await mediaRoot(), 'sample-'));
  try {
    const images = [];
    for (const [index, frame] of frames.entries()) {
      const destination = join(folder, `frame-${index}.jpg`);
      await ffmpeg(['-ss', seconds(frame), '-i', file, '-frames:v', '1', '-vf', "scale='min(512,iw)':-2", destination]);
      const jpg = await readFile(destination);
      images.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpg.toString('base64') } });
    }
    return images;
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function detectFaces(file: string, start: number, end: number): Promise<FaceBox[]> {
  try {
    const { stdout } = await runPython('faces.py', [file, String(start), String(end)]);
    return JSON.parse(stdout);
  } catch {
    throw new Error('Face analysis requires the configured OpenCV worker.');
  }
}

export async function beats(file: string) {
  const folder = await mkdtemp(join(await mediaRoot(), 'beats-'));
  try {
    const pcm = join(folder, 'beats.f32');
    await ffmpeg(['-i', file, '-vn', '-ar', '12000', '-ac', '1', '-f', 'f32le', pcm]);
    const buffer = await readFile(pcm);
    const samples = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4);
    const hop = 240;
    const energies: number[] = [];
    for (let offset = 0; offset + hop <= samples.length; offset += hop) {
      let energy = 0;
      for (let index = offset; index < offset + hop; index++) energy += samples[index] ** 2;
      energies.push(Math.sqrt(energy / hop));
    }
    const hits: number[] = [];
    let previous = -20;
    for (let index = 12; index + 2 < energies.length; index++) {
      const local = energies.slice(index - 8, index).reduce((a, b) => a + b, 0) / 8;
      if (index - previous >= 13 && energies[index] >= Math.max(.018, local * 1.85)
        && energies[index] >= energies[index - 1] && energies[index] >= energies[index + 1]) {
        hits.push(Math.round(index * hop / 12000 * FPS));
        previous = index;
      }
    }
    return hits.slice(0, 250);
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
