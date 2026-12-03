import { join } from 'node:path';
import { assetPath, readAsset, serveFile } from '@/lib/media.server';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    await readAsset(id);
    return await serveFile(join(assetPath(id), 'video.mp4'), 'video/mp4', request.headers.get('range'));
  } catch {
    return new Response(null, { status: 404 });
  }
}
