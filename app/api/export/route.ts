import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { assetPath, encoding, ffmpeg, mediaRoot, readAsset, reserveJob, serveFile } from '@/lib/media.server';
import { type Asset, type Clip, FPS, MAX_CLIPS, MAX_FRAMES, lengthOf } from '@/lib/project';

export const runtime = 'nodejs';

async function parseClips(request: Request) {
  const raw = await request.json();
  const clips = raw?.tracks?.[0]?.clips as Clip[] | undefined;
  if (raw?.version !== 1 || raw.tracks?.length !== 1 || raw.tracks[0].type !== 'video'
    || !Array.isArray(clips) || clips.length < 1 || clips.length > MAX_CLIPS) {
    throw new Error('Invalid timeline');
  }
  const assets = new Map<string, Asset>();
  let frames = 0;
  for (const clip of clips) {
    if (!clip || typeof clip.assetId !== 'string' || !Number.isInteger(clip.inFrame)
      || !Number.isInteger(clip.outFrame) || clip.inFrame < 0 || clip.inFrame >= clip.outFrame) {
      throw new Error('Invalid cut');
    }
    const asset = assets.get(clip.assetId) ?? await readAsset(clip.assetId);
    if (clip.outFrame > asset.frames) throw new Error('Cut exceeds source');
    assets.set(asset.id, asset);
    frames += lengthOf(clip);
  }
  if (frames > MAX_FRAMES) throw new Error('Timeline exceeds 10 minutes');
  return { clips, assetIds: [...assets.keys()] };
}

export async function POST(request: Request) {
  if (Number(request.headers.get('content-length')) > 65_536) {
    return Response.json({ error: 'Project data is too large.' }, { status: 413 });
  }
  let timeline;
  try {
    timeline = await parseClips(request);
  } catch {
    return Response.json({ error: 'Export needs a valid timeline of 1–50 clips and at most 10 minutes.' }, { status: 422 });
  }
  const release = reserveJob();
  if (!release) return Response.json({ error: 'The media worker is busy. Try again in a moment.' }, { status: 503 });

  let folder: string | undefined;
  let streaming = false;
  try {
    folder = await mkdtemp(join(await mediaRoot(), 'export-'));
    const target = folder;
    const output = join(target, 'timeline.mp4');
    const inputs = timeline.assetIds.flatMap((id) => ['-threads', '2', '-i', join(assetPath(id), 'video.mp4')]);
    const cuts = timeline.clips.flatMap((clip, index) => {
      const input = timeline.assetIds.indexOf(clip.assetId);
      const beginSample = clip.inFrame * 48000 / FPS;
      const endSample = clip.outFrame * 48000 / FPS;
      return [
        `[${input}:v]trim=start_frame=${clip.inFrame}:end_frame=${clip.outFrame},setpts=PTS-STARTPTS[v${index}]`,
        `[${input}:a]atrim=start_sample=${beginSample}:end_sample=${endSample},asetpts=PTS-STARTPTS[a${index}]`,
      ];
    });
    const segments = timeline.clips.map((_, index) => `[v${index}][a${index}]`).join('');
    const filter = [
      ...cuts,
      `${segments}concat=n=${timeline.clips.length}:v=1:a=1[joined][a]`,
      `[joined]setpts=N/(${FPS}*TB)[v]`,
    ].join(';');
    await ffmpeg([...inputs, '-filter_complex', filter, '-map', '[v]', '-map', '[a]', '-r', String(FPS), ...encoding, output]);
    const result = await serveFile(output, 'video/mp4', null, 'ai-edit-export.mp4', () => {
      void rm(target, { recursive: true, force: true }).catch(() => undefined);
    });
    streaming = true;
    return result;
  } catch {
    return Response.json({ error: 'FFmpeg could not finish the export. Try a shorter timeline.' }, { status: 500 });
  } finally {
    release();
    if (folder && !streaming) await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
