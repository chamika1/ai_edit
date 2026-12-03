import { reserveJob } from '@/lib/media.server';
import { learnStyle } from '@/lib/references.server';
import { readJson } from '@/lib/tools.server';

export async function POST(request: Request) {
  const release = reserveJob();
  if (!release) return Response.json({ error: 'The media worker is busy.' }, { status: 503 });
  try {
    const body = await readJson(request, 4096);
    const ids = Array.isArray(body.assets) ? body.assets.filter((id: unknown) => typeof id === 'string') : [];
    const links = Array.isArray(body.links) ? body.links.filter((link: unknown) => typeof link === 'string') : [];
    if (body.permission !== true) throw new Error('Confirm you have permission to analyze these references.');
    if (ids.length + links.length < 1 || ids.length + links.length > 5) throw new Error('Choose 1–5 reference clips.');
    return Response.json({ style: await learnStyle(ids, links) });
  } catch (error) {
    return Response.json({ error: error instanceof Error && !('code' in error) ? error.message : 'Reference analysis failed.' }, { status: 422 });
  } finally {
    release();
  }
}
