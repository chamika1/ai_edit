import { polishTranscript } from '@/lib/deepseek.server';
import { readAsset, reserveJob } from '@/lib/media.server';
import { languages, transcribeAsset } from '@/lib/transcription.server';
import { startJob } from '@/lib/jobs.server';
import { readJson } from '@/lib/tools.server';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const release = reserveJob();
  if (!release) return Response.json({ error: 'The media worker is busy. Try again shortly.' }, { status: 503 });
  try {
    const body = await readJson(request, 9000);
    const language = String(body.language || 'auto');
    if (language !== 'auto' && !languages.test(language)) throw new Error('Choose a valid transcription language.');
    const asset = await readAsset(String(body.assetId));
    const provider = body.provider === 'google' || body.provider === 'gemini' || body.provider === 'whisper' ? body.provider : 'auto';
    const hint = String(body.hint || '').slice(0, 400);
    async function generate() {
      const transcript = await transcribeAsset(asset, language, hint, provider);
      if (body.polish === false || !transcript.language.toLowerCase().startsWith('si') || !process.env.DEEPSEEK_API_KEY) return transcript;
      try {
        return await polishTranscript(transcript);
      } catch {
        return { ...transcript, polishWarning: 'DeepSeek polish could not finish. Review the original captions or retry polish.' };
      }
    }
    if (body.queued) {
      const id = startJob('Transcribing and preparing captions', async () => ({ result: await generate() }));
      return Response.json({ id }, { status: 202 });
    }
    return Response.json(await generate());
  } catch (error) {
    return Response.json({ error: error instanceof Error && !('code' in error) ? error.message : 'Could not generate captions.' }, { status: 422 });
  } finally {
    release();
  }
}
