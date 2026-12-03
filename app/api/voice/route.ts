import { reserveJob } from '@/lib/media.server';
import { readJson } from '@/lib/tools.server';
import { generateVoice } from '@/lib/voice.server';

export async function POST(request: Request) {
  const release = reserveJob();
  if (!release) return Response.json({ error: 'The media worker is busy.' }, { status: 503 });
  try {
    const body = await readJson(request, 12000);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 2500) throw new Error('Enter 1–2,500 characters for the voiceover.');
    const asset = await generateVoice(text, String(body.voice || 'Kore'), String(body.direction || '').slice(0, 250));
    return Response.json(asset, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error && !('code' in error) ? error.message : 'Could not create a voiceover.' }, { status: 422 });
  } finally {
    release();
  }
}
