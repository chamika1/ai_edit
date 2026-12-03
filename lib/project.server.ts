import { readAsset } from './media.server';
import { type Asset, type Project, MAX_CLIPS, MAX_FRAMES, layout } from './project';
import { animations, frameFits, looks, masks, ratios, styles, transitions, videoBlends } from './studio';

export function numberIn(value: unknown, low: number, high: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
}
export function frameIn(value: unknown, low: number, high: number) {
  return numberIn(value, low, high) && Number.isInteger(value);
}
export function stringIn(value: unknown, max: number) {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function transformValid(transform: unknown) {
  if (!transform || typeof transform !== 'object') return false;
  const t = transform as Record<string, unknown>;
  return numberIn(t.x, -100, 100) && numberIn(t.y, -100, 100) && numberIn(t.scale, 0.1, 4)
    && numberIn(t.rotation, -360, 360) && numberIn(t.opacity, 0, 1);
}

export async function validateProject(value: unknown): Promise<{ project: Project; total: number; assets: Map<string, Asset> }> {
  const raw = value as Project;
  check(raw?.version === 1 && Array.isArray(raw.tracks) && raw.tracks.length === 1 && raw.tracks[0]?.type === 'video'
    && Array.isArray(raw.tracks[0].clips), 'Invalid project document.');
  check(raw.ratio === undefined || ratios.includes(raw.ratio), 'Invalid aspect ratio.');
  check(raw.frameFit === undefined || frameFits.includes(raw.frameFit), 'Invalid canvas framing.');
  check(raw.captionStyle === undefined || styles.includes(raw.captionStyle), 'Invalid caption style.');
  check(raw.goldenLine === undefined || (typeof raw.goldenLine === 'string' && raw.goldenLine.length <= 1500), 'Invalid style profile.');
  const clips = raw.tracks[0].clips;
  check(clips.length >= 1 && clips.length <= MAX_CLIPS, 'Use between 1 and 50 video clips.');
  const ids = new Set<string>();
  const assets = new Map<string, Asset>();
  async function load(id: string) {
    check(stringIn(id, 36), 'Invalid media ID.');
    const asset = assets.get(id) ?? await readAsset(id).catch(() => null);
    check(asset, 'Some linked media could not be found.');
    assets.set(id, asset);
    return asset;
  }

  if (raw.captionFontId !== undefined) check((await load(raw.captionFontId)).kind === 'font', 'Invalid caption font.');
  for (const clip of clips) {
    check(clip && stringIn(clip.id, 100) && !ids.has(clip.id), 'Invalid or duplicate clip ID.');
    ids.add(clip.id);
    const asset = await load(clip.assetId);
    check(!asset.kind || asset.kind === 'video', 'The main track requires video.');
    check(frameIn(clip.inFrame, 0, asset.frames - 1) && frameIn(clip.outFrame, clip.inFrame + 1, asset.frames), 'A cut is outside its source.');
    const options = clip.options;
    if (!options) continue;
    if (options.lutId !== undefined) check((await load(options.lutId)).kind === 'lut', 'Invalid clip LUT.');
    check(options.look === undefined || looks.includes(options.look), 'Invalid color preset.');
    check(options.transition === undefined || transitions.includes(options.transition), 'Invalid transition.');
    check(options.volume === undefined || numberIn(options.volume, 0, 2), 'Invalid clip volume.');
    check(options.background === undefined || ['remove', 'blur'].includes(options.background), 'Invalid background effect.');
    check(options.blur === undefined || ['blur', 'pixelate'].includes(options.blur), 'Invalid face effect.');
    check(options.subject === undefined || frameIn(options.subject, 1, 10_000), 'Invalid subject.');
    check(options.blurIds === undefined || (Array.isArray(options.blurIds) && options.blurIds.length <= 20
      && options.blurIds.every((id) => frameIn(id, 1, 10_000))), 'Invalid face selection.');
    if (options.faces !== undefined) {
      check(Array.isArray(options.faces) && options.faces.length <= 4000, 'Too many face samples.');
      check(options.faces.every((face) => face && frameIn(face.frame, 0, asset.frames - 1) && frameIn(face.id, 1, 10_000)
        && numberIn(face.x, 0, 1) && numberIn(face.y, 0, 1) && numberIn(face.w, 0.002, 1) && numberIn(face.h, 0.002, 1)
        && face.x + face.w <= 1.001 && face.y + face.h <= 1.001), 'Invalid face coordinates.');
    }
  }
  const total = layout(raw).at(-1)!.end;
  check(total <= MAX_FRAMES, 'Timeline is outside the supported frame range.');

  const layers = raw.layers ?? [];
  check(Array.isArray(layers) && layers.length <= 50, 'Use at most 50 overlay and audio clips.');
  for (const layer of layers) {
    check(layer && stringIn(layer.id, 100) && !ids.has(layer.id), 'Invalid or duplicate layer ID.');
    ids.add(layer.id);
    check(frameIn(layer.start, 0, MAX_FRAMES - 1) && frameIn(layer.end, layer.start + 1, MAX_FRAMES), 'Invalid layer timing.');
    if (layer.kind === 'text' || layer.kind === 'image') {
      check(transformValid(layer.transform), 'Invalid layer transform.');
      check(layer.keys === undefined || (Array.isArray(layer.keys) && layer.keys.length <= 16
        && layer.keys.every((key, index, keys) => transformValid(key) && frameIn(key.frame, layer.start, layer.end - 1)
          && (!index || key.frame > keys[index - 1].frame))), 'Invalid animation keyframes.');
    }
    switch (layer.kind) {
      case 'video': {
        const asset = await load(layer.assetId);
        check((!asset.kind || asset.kind === 'video') && transformValid(layer.transform)
          && frameIn(layer.inFrame, 0, asset.frames - 1)
          && layer.inFrame + layer.end - layer.start <= asset.frames, 'Invalid video overlay.');
        check(layer.blend === undefined || videoBlends.includes(layer.blend), 'Invalid video blend mode.');
        break;
      }
      case 'text':
        if (layer.fontId !== undefined) check((await load(layer.fontId)).kind === 'font', 'Invalid title font.');
        check(stringIn(layer.text, 400) && /^#[\da-f]{6}$/i.test(layer.color) && animations.includes(layer.animation), 'Invalid title.');
        break;
      case 'image':
        check((await load(layer.assetId)).kind === 'image', 'Image overlay requires an image.');
        check(layer.mask === undefined || masks.includes(layer.mask), 'Invalid overlay mask.');
        check(layer.blend === undefined || ['normal', 'multiply', 'screen'].includes(layer.blend), 'Invalid blend mode.');
        break;
      case 'audio': {
        const asset = await load(layer.assetId);
        check(asset.kind === 'audio' && frameIn(layer.inFrame, 0, asset.frames - 1)
          && layer.end - layer.start + layer.inFrame <= asset.frames && numberIn(layer.volume, 0, 2), 'Invalid audio layer.');
        break;
      }
      case 'adjustment':
        if (layer.lutId !== undefined) check((await load(layer.lutId)).kind === 'lut', 'Invalid adjustment LUT.');
        check(looks.includes(layer.look), 'Invalid adjustment layer.');
        break;
      default:
        throw new Error('Unsupported layer type.');
    }
  }

  const transcripts = raw.transcripts ?? {};
  check(typeof transcripts === 'object' && !Array.isArray(transcripts) && Object.keys(transcripts).length <= 50, 'Invalid transcripts.');
  for (const [id, transcript] of Object.entries(transcripts)) {
    if (!assets.has(id)) continue;
    const limit = assets.get(id)!.frames;
    check(Array.isArray(transcript?.cues) && transcript.cues.length <= 180_000, 'Invalid caption list.');
    const wordValid = (word: { text: string; start: number; end: number }) => word && stringIn(word.text, 600)
      && frameIn(word.start, 0, limit - 1) && frameIn(word.end, word.start + 1, limit);
    check(transcript.cues.every((cue) => wordValid(cue) && stringIn(cue.id, 100) && (cue.words === undefined
      || (Array.isArray(cue.words) && cue.words.length <= 30 && cue.words.every(wordValid)))), 'Invalid caption timing or text.');
  }
  // Use stored media metadata for referenced assets and ignore browser-supplied file paths.
  return { project: raw, total, assets };
}
