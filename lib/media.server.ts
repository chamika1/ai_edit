import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { libraryItem } from './editor-library';
import { type Asset, FPS } from './project';

const exec = promisify(execFile);
const root = resolve(/*turbopackIgnore: true*/ process.env.MEDIA_DIR || '.media');
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export async function mediaRoot() {
  await mkdir(root, { recursive: true, mode: 0o700 });
  return root;
}

export function assetPath(id: string) {
  if (!uuid.test(id)) throw new Error('Invalid asset ID');
  return join(/*turbopackIgnore: true*/ root, id);
}

export async function readAsset(id: string): Promise<Asset> {
  const item = libraryItem(id);
  if (item) return item.asset;
  return JSON.parse(await readFile(join(assetPath(id), 'asset.json'), 'utf8'));
}

export async function probe(file: string) {
  const { stdout } = await exec('ffprobe', [
    '-v', 'error', '-protocol_whitelist', 'file', '-show_entries',
    'format=duration:stream=codec_type,codec_name,pix_fmt,channels,width,height,nb_frames,duration:stream_tags=alpha_mode', '-of', 'json', file,
  ], { timeout: 15_000 });
  return JSON.parse(stdout) as {
    streams?: { codec_type: string; codec_name?: string; pix_fmt?: string; tags?: Record<string, string>; channels?: number; width?: number; height?: number; nb_frames?: string; duration?: string }[];
    format?: { duration?: string };
  };
}

export async function ffmpeg(args: string[], cwd?: string) {
  await exec('ffmpeg', [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-filter_threads', '2',
    '-filter_complex_threads', '2', ...args,
  ], { cwd, timeout: 12 * 60 * 60_000, maxBuffer: 1024 * 1024 });
}

export const dimensions = 'scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1';

export const encoding = [
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
  '-threads', '2', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-movflags', '+faststart',
];

export async function normalize(input: string, output: string, audio: boolean, long = false) {
  const silentInput = audio ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'];
  await ffmpeg([
    '-protocol_whitelist', 'file', '-threads', '2', '-i', input, ...silentInput,
    '-map', '0:v:0', '-map', audio ? '0:a:0' : '1:a:0',
    '-vf', `${dimensions},fps=${FPS}`, '-af', 'aresample=async=1:first_pts=0,apad',
    '-shortest', ...encoding, ...(long ? ['-preset', 'ultrafast', '-crf', '23'] : []), output,
  ]);
}

export async function serveFile(file: string, type: string, range: string | null = null, name?: string, cleanup?: () => void) {
  const { size } = await stat(file);
  const headers = new Headers({ 'Content-Type': type, 'Cache-Control': 'private, no-store' });
  if (type.startsWith('video/') || type === 'audio/mp4') headers.set('Accept-Ranges', 'bytes');
  if (name) headers.set('Content-Disposition', `attachment; filename="${name}"`);
  let start = 0;
  let end = size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    if (match[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else {
      start = Math.max(0, size - Number(match[2]));
    }
    if (start > end || !Number.isSafeInteger(start)) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  headers.set('Content-Length', String(end - start + 1));
  const stream = createReadStream(file, { start, end });
  if (cleanup) stream.once('close', cleanup);
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: range ? 206 : 200, headers });
}

let activeJobs = 0;
export function reserveJob() {
  if (activeJobs >= 2) return null;
  activeJobs++;
  return () => { activeJobs--; };
}
