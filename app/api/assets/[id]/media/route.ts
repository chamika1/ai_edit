import { sourcePath } from '@/lib/assets.server';
import { readAsset, serveFile } from '@/lib/media.server';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const asset = await readAsset((await context.params).id);
    const type = asset.kind === 'audio' ? 'audio/mp4' : asset.kind === 'image' ? 'image/png' : 'video/mp4';
    return await serveFile(sourcePath(asset), type, asset.kind === 'image' ? null : request.headers.get('range'));
  } catch {
    return new Response(null, { status: 404 });
  }
}
