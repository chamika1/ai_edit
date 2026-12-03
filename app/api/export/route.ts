import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { mediaRoot, reserveJob, serveFile } from '@/lib/media.server';
import { validateProject } from '@/lib/project.server';
import { outputTypes, renderTimeline } from '@/lib/render.server';
import { type ExportOptions, formats, resolutions } from '@/lib/studio';
import { startJob } from '@/lib/jobs.server';
import { readJson } from '@/lib/tools.server';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const release = reserveJob();
  if (!release) return Response.json({ error: 'The media worker is busy. Try again in a moment.' }, { status: 503 });
  let folder: string | undefined;
  let streaming = false;
  try {
    const raw = await readJson(request, 36_000_000);
    const timeline = await validateProject(raw.project ?? raw);
    const format = formats.includes(raw.format) ? raw.format as ExportOptions['format'] : 'mp4';
    const resolution = resolutions.includes(raw.resolution) ? raw.resolution as ExportOptions['resolution'] : 720;
    if (raw.queued === true) {
      const id = startJob('Rendering timeline', async () => {
        const folder = await mkdtemp(join(await mediaRoot(), 'export-'));
        try {
          const path = await renderTimeline(timeline, folder, { format, resolution });
          const type = outputTypes[format];
          return { file: { path, folder, mime: type.mime, name: `ai-edit-export.${type.extension}` } };
        } catch (error) {
          console.error('Queued media render failed:', (error as { stderr?: string }).stderr?.slice(-1400));
          await rm(folder, { recursive: true, force: true }).catch(() => undefined);
          throw new Error(error instanceof Error && !('code' in error) ? error.message : 'FFmpeg could not finish the export.');
        }
      });
      return Response.json({ id }, { status: 202 });
    }
    folder = await mkdtemp(join(await mediaRoot(), 'export-'));
    const target = folder;
    const output = await renderTimeline(timeline, target, { format, resolution });
    const type = outputTypes[format];
    const result = await serveFile(output, type.mime, null, `ai-edit-export.${type.extension}`, () => {
      void rm(target, { recursive: true, force: true }).catch(() => undefined);
    });
    streaming = true;
    return result;
  } catch (error) {
    const mediaError = error instanceof Error && 'code' in error;
    if (mediaError) console.error('Media render failed:', (error as { stderr?: string }).stderr?.slice(-1200));
    return Response.json({ error: error instanceof Error && !mediaError ? error.message : 'FFmpeg could not finish the export.' }, { status: 422 });
  } finally {
    release();
    if (folder && !streaming) await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
