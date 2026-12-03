import { sourcePath } from '@/lib/assets.server';
import { readAsset, serveFile } from '@/lib/media.server';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const asset = await readAsset((await context.params).id);
    const type = asset.kind === 'audio' ? 'audio/mp4' : asset.kind === 'image' ? 'image/png' :
      asset.kind === 'font' ? (asset.extension === 'otf' ? 'font/otf' : 'font/ttf') :
        asset.kind === 'lut' ? 'text/plain; charset=utf-8' : 'video/mp4';
    return await serveFile(sourcePath(asset), type, type.endsWith('/mp4') ? request.headers.get('range') : null);
  } catch {
    return new Response(null, { status: 404 });
  }
}
