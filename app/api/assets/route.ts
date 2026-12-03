import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { mediaKind } from '@/lib/asset-types';
import { saveAsset } from '@/lib/assets.server';
import { reserveJob } from '@/lib/media.server';
import { MAX_UPLOAD } from '@/lib/project';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return new Response(null, { status: 403 });
  const body = request.body;
  if (!body) return Response.json({ error: 'Choose a media file first.' }, { status: 400 });
  if (Number(request.headers.get('content-length')) > MAX_UPLOAD) return tooLarge();
  const release = reserveJob();
  if (!release) return Response.json({ error: 'The media worker is busy. Try again in a moment.' }, { status: 503 });
  let bytes = 0;
  try {
    const rawName = request.headers.get('x-file-name') || 'Media';
    const name = decodeURIComponent(rawName).replace(/[\u0000-\u001f/\\]/g, '').slice(0, 160) || 'Media';
    const type = request.headers.get('x-media-kind');
    const kind = type === 'image' || type === 'audio' ? type : mediaKind(name);
    const asset = await saveAsset(name, async (file) => {
      const limit = new Transform({
        transform(chunk, _encoding, callback) {
          bytes += chunk.length;
          callback(bytes > MAX_UPLOAD ? new Error('Upload is too large') : null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(body as import('node:stream/web').ReadableStream), limit, createWriteStream(file), { signal: request.signal });
    }, kind);
    return Response.json(asset, { status: 201 });
  } catch {
    if (bytes > MAX_UPLOAD) return tooLarge();
    return Response.json({ error: 'Could not read this media. Try MP4, MOV, WebM, MP3, WAV, PNG, JPEG, WebP, CUBE, 3DL, TTF or OTF.' }, { status: 422 });
  } finally {
    release();
  }
}

function tooLarge() {
  return Response.json({ error: 'Choose a file under 200 MB.' }, { status: 413 });
}
