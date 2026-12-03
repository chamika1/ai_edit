import { alphaPath } from '@/lib/assets.server';
import { readAsset, serveFile } from '@/lib/media.server';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const asset = await readAsset((await context.params).id);
    if (!asset.alpha) return new Response(null, { status: 404 });
    return await serveFile(alphaPath(asset), 'video/webm', request.headers.get('range'));
  } catch {
    return new Response(null, { status: 404 });
  }
}
