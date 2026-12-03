import { editWithClaude, removeFillers, removeSilence } from '@/lib/agent.server';
import { startJob } from '@/lib/jobs.server';
import { reserveJob } from '@/lib/media.server';
import { validateProject } from '@/lib/project.server';
import { readJson } from '@/lib/tools.server';

export async function POST(request: Request) {
  const release = reserveJob();
  if (!release) return Response.json({ error: 'The media worker is busy.' }, { status: 503 });
  try {
    const data = await readJson(request, 36_000_000);
    const { project } = await validateProject(data.project);
    if (data.action === 'silence' || data.action === 'fillers') {
      const revised = data.action === 'silence' ? await removeSilence(project) : removeFillers(project);
      await validateProject(revised);
      return Response.json({
        project: revised, changed: revised !== project,
        summary: revised === project ? 'No matching passages to remove.' : 'Cuts are ready. Play the draft before accepting.',
      });
    }
    const prompt = typeof data.prompt === 'string' ? data.prompt.trim() : '';
    if (!prompt || prompt.length > 1800) throw new Error('Enter an editing request of up to 1,800 characters.');
    const mode = data.mode === 'auto' || data.mode === 'review' ? data.mode : 'quick';
    if (data.queued) {
      const id = startJob('Preparing Claude draft', async () => ({ result: await editWithClaude(project, prompt, mode, data.faces === true) }));
      return Response.json({ id }, { status: 202 });
    }
    return Response.json(await editWithClaude(project, prompt, mode, data.faces === true));
  } catch (error) {
    return Response.json({ error: error instanceof Error && !('code' in error) ? error.message : 'Could not prepare the edit.' }, { status: 422 });
  } finally {
    release();
  }
}
