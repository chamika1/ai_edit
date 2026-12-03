import { stat } from 'node:fs/promises';
import { basename, isAbsolute, extname } from 'node:path';
import { saveAsset } from '@/lib/assets.server';
import { startJob } from '@/lib/jobs.server';
import { readJson } from '@/lib/tools.server';

export async function POST(request: Request) {
  const secret = process.env.DESKTOP_IMPORT_TOKEN;
  if (!secret || request.headers.get('x-desktop-token') !== secret) return new Response(null, { status: 404 });
  try {
    const { file } = await readJson(request, 16_384);
    if (typeof file !== 'string' || !isAbsolute(file) || !(await stat(file)).isFile()) throw new Error('Choose a local file.');
    const extension = extname(file).toLowerCase();
    const kind = ['.png', '.jpg', '.jpeg', '.webp', '.bmp'].includes(extension) ? 'image' :
      ['.mp3', '.wav', '.m4a', '.flac', '.aac', '.ogg'].includes(extension) ? 'audio' : 'video';
    const id = startJob('Preparing local media', async () => {
      try { return { result: await saveAsset(basename(file), async () => undefined, kind, file) }; }
      catch { throw new Error('FFmpeg could not read the chosen file or write the editing proxy.'); }
    });
    return Response.json({ id }, { status: 202 });
  } catch {
    return Response.json({ error: 'Could not access the selected local file.' }, { status: 422 });
  }
}
