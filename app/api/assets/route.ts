import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { assetPath, ffmpeg, mediaRoot, normalize, probe, reserveJob } from '@/lib/media.server';
import { type Asset, FPS, MAX_FRAMES, MAX_UPLOAD } from '@/lib/project';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (!request.body) return Response.json({ error: 'Choose a video file first.' }, { status: 400 });
  if (Number(request.headers.get('content-length')) > MAX_UPLOAD) return tooLarge();
  const release = reserveJob();
  if (!release) return Response.json({ error: 'The media worker is busy. Try again in a moment.' }, { status: 503 });
  const id = randomUUID();
  const folder = assetPath(id);
  const source = join(folder, 'upload');
  const video = join(folder, 'video.mp4');
  let bytes = 0;
  let saved = false;
  try {
    const rawName = request.headers.get('x-file-name') || 'Video';
    const name = decodeURIComponent(rawName).replace(/[\u0000-\u001f/\\]/g, '').slice(0, 160) || 'Video';
    await mediaRoot();
    await mkdir(folder, { mode: 0o700 });
    const limit = new Transform({
      transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        callback(bytes > MAX_UPLOAD ? new Error('Upload is too large') : null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(request.body as import('node:stream/web').ReadableStream), limit, createWriteStream(source), { signal: request.signal });
    const data = await probe(source);
    const stream = data.streams?.find((candidate) => candidate.codec_type === 'video');
    const duration = Math.max(Number(data.format?.duration) || 0, Number(stream?.duration) || 0);
    if (!stream || duration <= 0 || duration > MAX_FRAMES / FPS) {
      return Response.json({ error: 'Choose a video between one frame and 10 minutes long.' }, { status: 422 });
    }
    await normalize(source, video, Boolean(data.streams?.some((candidate) => candidate.codec_type === 'audio')));
    const normalized = await probe(video);
    const frames = Number(normalized.streams?.find((candidate) => candidate.codec_type === 'video')?.nb_frames);
    if (!Number.isSafeInteger(frames) || frames < 1 || frames > MAX_FRAMES) throw new Error('Invalid frame count');
    await ffmpeg(['-i', video, '-frames:v', '1', '-vf', 'scale=320:180', join(folder, 'poster.jpg')]);
    const asset: Asset = { id, name, frames };
    await rm(source);
    await writeFile(join(folder, 'asset.json'), JSON.stringify(asset));
    saved = true;
    return Response.json(asset, { status: 201 });
  } catch {
    if (bytes > MAX_UPLOAD) return tooLarge();
    return Response.json({ error: 'Could not read this video. Try an MP4, MOV or WebM file.' }, { status: 422 });
  } finally {
    release();
    if (!saved) await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}

function tooLarge() {
  return Response.json({ error: 'Choose a video under 200 MB.' }, { status: 413 });
}
