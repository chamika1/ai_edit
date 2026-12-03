import { generateImage } from '@/lib/images.server';
import { reserveJob } from '@/lib/media.server';
import { readJson } from '@/lib/tools.server';

export async function POST(request: Request) {
  const release = reserveJob();
  if (!release) return Response.json({ error: 'The media worker is busy.' }, { status: 503 });
  try {
    const data = await readJson(request, 8000);
    const prompt = typeof data.prompt === 'string' ? data.prompt.trim() : '';
    if (!prompt || prompt.length > 1500) throw new Error('Describe the artwork in 1–1,500 characters.');
    return Response.json(await generateImage(prompt, String(data.ratio || '16:9')), { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error && !('code' in error) ? error.message : 'Could not generate artwork.' }, { status: 422 });
  } finally {
    release();
  }
}
