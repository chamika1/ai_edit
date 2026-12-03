import { startJob } from '@/lib/jobs.server';
import { mediaLink } from '@/lib/link.server';
import { type Project } from '@/lib/project';
import { numberIn, stringIn } from '@/lib/project.server';
import { makeReel } from '@/lib/reels.server';
import { languages } from '@/lib/transcription.server';
import { readJson } from '@/lib/tools.server';

export async function POST(request: Request) {
  try {
    const input = await readJson(request, 36_000_000);
    const duration = input.duration;
    if (!numberIn(duration, 5, 180)) throw new Error('Choose a reel length between 5 and 180 seconds.');
    const language = typeof input.language === 'string' && languages.test(input.language) ? input.language : 'auto';
    const link = stringIn(input.link, 500) ? input.link : undefined;
    const assetId = stringIn(input.assetId, 36) ? input.assetId : undefined;
    if (!link && !assetId) throw new Error('Choose a source video or enter a video link.');
    if (link) {
      if (input.permission !== true) throw new Error('Confirm that you have permission to download and edit the source.');
      if (process.env.ENABLE_REFERENCE_DOWNLOADS !== '1') throw new Error('Online video import is available on desktop.');
      mediaLink(link);
    }
    const current = input.project as Project | undefined;
    const project: Project | undefined = current?.version === 1 && Array.isArray(current.assets)
      ? { version: 1, assets: current.assets.slice(0, 100), tracks: [{ id: 'v1', type: 'video', clips: [] }], goldenLine: String(current.goldenLine ?? '').slice(0, 1500),
        transcripts: assetId && current.transcripts?.[assetId] ? { [assetId]: current.transcripts[assetId] } : undefined } : undefined;
    const id = startJob('Finding reel highlights', async () => {
      const result = await makeReel({
        project, assetId, link, duration, language, prompt: String(input.prompt ?? '').slice(0, 800),
        useClaude: input.useClaude === true, style: input.style === 'clean' || input.style === 'cinematic' ? input.style : 'fast',
      });
      return { result };
    });
    return Response.json({ id }, { status: 202 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Could not start the reel.' }, { status: 422 });
  }
}
