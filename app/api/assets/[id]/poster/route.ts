import { join } from 'node:path';
import { assetPath, readAsset, serveFile } from '@/lib/media.server';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    await readAsset(id);
    return await serveFile(join(assetPath(id), 'poster.jpg'), 'image/jpeg');
  } catch {
    return new Response(null, { status: 404 });
  }
}
