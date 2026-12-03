import { beats, detectFaces, scenes, silence } from '@/lib/analysis.server';
import { sourcePath } from '@/lib/assets.server';
import { readAsset, reserveJob } from '@/lib/media.server';
import { frameIn, numberIn } from '@/lib/project.server';
import { readJson } from '@/lib/tools.server';

export async function POST(request: Request) {
  const release = reserveJob();
  if (!release) return Response.json({ error: 'The media worker is busy.' }, { status: 503 });
  try {
    const body = await readJson(request, 4096);
    const asset = await readAsset(String(body.assetId));
    const source = sourcePath(asset);
    const hasAudio = !asset.kind || asset.kind === 'video' || asset.kind === 'audio';
    if (body.kind === 'silence' && hasAudio) {
      const threshold = numberIn(body.threshold, -60, -15) ? body.threshold : -37;
      return Response.json({ ranges: await silence(source, threshold) });
    }
    if (body.kind === 'beats' && hasAudio) return Response.json({ beats: await beats(source) });
    if ((!asset.kind || asset.kind === 'video') && body.kind === 'scenes') return Response.json({ scenes: await scenes(source) });
    if ((!asset.kind || asset.kind === 'video') && body.kind === 'faces') {
      if (body.consent !== true) throw new Error('Confirm permission to process faces in this footage.');
      const start = frameIn(body.start, 0, asset.frames - 1) ? body.start : 0;
      const end = frameIn(body.end, start + 1, asset.frames) ? body.end : asset.frames;
      const result = await detectFaces(source, start, end);
      if (result.length > 4000) throw new Error('Select a shorter clip for face tracking.');
      return Response.json({ faces: result });
    }
    throw new Error('This media does not support the selected analysis.');
  } catch (error) {
    return Response.json({ error: error instanceof Error && !('code' in error) ? error.message : 'Analysis failed for this media.' }, { status: 422 });
  } finally {
    release();
  }
}
