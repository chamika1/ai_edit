import { type Project, FPS, layout } from './project';

export const ratioPresets = {
  '16:9': { label: 'YouTube', width: 16, height: 9 },
  '1:1': { label: 'Square', width: 1, height: 1 },
  '4:5': { label: 'Facebook Feed', width: 4, height: 5 },
  '9:16': { label: 'Reels', width: 9, height: 16 },
} as const;
export const ratios = Object.keys(ratioPresets) as Ratio[];
export const resolutions = [720, 1080, 1440, 2160] as const;
export const frameFits = ['fit', 'fill'] as const;
export const styles = ['outline', 'karaoke', 'pop', 'boxed'] as const;
export const looks = ['original', 'cinematic', 'mono', 'warm', 'vivid', 'grain'] as const;
export const transitions = ['cut', 'fade', 'slide', 'zoom', 'glitch', 'whip', 'dissolve'] as const;
export const animations = ['none', 'fade', 'pop', 'rise', 'typewriter'] as const;
export const formats = ['mp4', 'mov', 'webm', 'gif', 'transparent'] as const;
export const masks = ['none', 'rectangle', 'circle', 'chroma'] as const;

export type Ratio = keyof typeof ratioPresets;
export type FrameFit = typeof frameFits[number];
export type CaptionStyle = typeof styles[number];
export type Look = typeof looks[number];
export type Transition = typeof transitions[number];
export type Animation = typeof animations[number];
export type ExportFormat = typeof formats[number];
export type Mask = typeof masks[number];

export interface Word {
  text: string;
  start: number;
  end: number;
}

export interface Cue extends Word {
  id: string;
  words?: Word[];
}

export interface Transcript {
  language: string;
  provider?: 'google' | 'gemini' | 'whisper';
  polished?: boolean;
  polishWarning?: string;
  cues: Cue[];
}

export interface Transform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

export interface Keyframe extends Transform { frame: number }

export interface FaceBox {
  id: number;
  frame: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ClipOptions {
  look?: Look;
  lutId?: string;
  transition?: Transition;
  denoise?: boolean;
  volume?: number;
  reframe?: boolean;
  subject?: number;
  blur?: 'blur' | 'pixelate';
  background?: 'remove' | 'blur';
  blurIds?: number[];
  faces?: FaceBox[];
}

interface LayerBase {
  id: string;
  start: number;
  end: number;
}

export interface TitleLayer extends LayerBase {
  kind: 'text';
  text: string;
  color: string;
  fontId?: string;
  animation: Animation;
  transform: Transform;
  keys?: Keyframe[];
}

export interface ImageLayer extends LayerBase {
  kind: 'image';
  assetId: string;
  transform: Transform;
  keys?: Keyframe[];
  mask?: Mask;
  blend?: 'normal' | 'multiply' | 'screen';
}

export const videoBlends = ['normal', 'screen', 'overlay', 'multiply'] as const;

export interface VideoLayer extends LayerBase {
  kind: 'video';
  assetId: string;
  inFrame: number;
  transform: Transform;
  blend?: typeof videoBlends[number];
  fullFrame?: boolean;
}

export interface AudioLayer extends LayerBase {
  kind: 'audio';
  assetId: string;
  inFrame: number;
  volume: number;
  denoise?: boolean;
}

export interface AdjustmentLayer extends LayerBase {
  kind: 'adjustment';
  look: Look;
  lutId?: string;
}

export type Layer = TitleLayer | AudioLayer | ImageLayer | VideoLayer | AdjustmentLayer;
export type LayerKind = Layer['kind'];
export const layerKinds = ['video', 'text', 'image', 'audio', 'adjustment'] as const;

export interface ExportOptions {
  format: ExportFormat;
  resolution: typeof resolutions[number];
}

export const defaultExport: ExportOptions = { format: 'mp4', resolution: 720 };
export const defaultTransform: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
export const clipBounds = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(maximum, value));
export const seconds = (frames: number) => (frames / FPS).toFixed(6);

export function renderSize(ratio: Ratio, resolution: number, format?: ExportFormat) {
  const { width, height } = ratioPresets[ratio];
  const base = resolution / Math.min(width, height);
  const scale = format === 'gif' ? Math.min(base, 720 / width) : base;
  return [Math.round(width * scale / 2) * 2, Math.round(height * scale / 2) * 2] as const;
}

export function faceFocus(face: FaceBox, sourceAspect: number) {
  const relative = sourceAspect * 9 / 16;
  return {
    x: clipBounds((face.x + face.w / 2 - .5) / Math.min(1, relative) + .5, 0, 1),
    y: clipBounds((face.y + face.h / 2 - .5) / Math.min(1, 1 / relative) + .5, 0, 1),
  };
}

export function transformAt(layer: ImageLayer | TitleLayer, frame: number): Transform {
  const keys = layer.keys;
  if (!keys?.length || frame < keys[0].frame) return layer.transform;
  const next = keys.findIndex((key) => key.frame > frame);
  if (next < 0) return keys[keys.length - 1];
  const a = keys[next - 1];
  const b = keys[next];
  const proportion = (frame - a.frame) / (b.frame - a.frame);
  return {
    x: a.x + (b.x - a.x) * proportion, y: a.y + (b.y - a.y) * proportion,
    scale: a.scale + (b.scale - a.scale) * proportion, rotation: a.rotation + (b.rotation - a.rotation) * proportion,
    opacity: a.opacity + (b.opacity - a.opacity) * proportion,
  };
}

export function projectCaptions(project: Project): Cue[] {
  if (project.captionsEnabled === false) return [];
  return layout(project).flatMap(({ clip, start }) => {
    const cues = project.transcripts?.[clip.assetId]?.cues ?? [];
    function projectWord(word: Word): Word {
      return {
        text: word.text,
        start: start + Math.max(word.start, clip.inFrame) - clip.inFrame,
        end: start + Math.min(word.end, clip.outFrame) - clip.inFrame,
      };
    }
    return cues.filter((cue) => cue.start < clip.outFrame && cue.end > clip.inFrame).map((cue) => {
      const words = cue.words?.filter((word) => word.start < clip.outFrame && word.end > clip.inFrame).map(projectWord);
      const clipped = cue.start < clip.inFrame || cue.end > clip.outFrame;
      return {
        ...projectWord(cue), id: `${clip.id}:${cue.id}`, words,
        text: clipped && words?.length ? words.map((word) => word.text).join(' ') : cue.text,
      };
    });
  });
}

export function groupWords(raw: Word[]) {
  const cues: Cue[] = [];
  let words: Word[] = [];
  function flush() {
    if (!words.length) return;
    cues.push({
      id: String(cues.length + 1), text: words.map((word) => word.text).join(' '),
      start: words[0].start, end: words.at(-1)!.end, words,
    });
    words = [];
  }
  for (const word of raw) {
    const previous = words.at(-1);
    if (previous && (words.length >= 5 || word.start - previous.end >= 14 || word.end - words[0].start > 105)) flush();
    words.push(word);
    if (/[.?!।]$/.test(word.text)) flush();
  }
  flush();
  return cues;
}

export function cutRanges(project: Project, ranges: { start: number; end: number }[]) {
  let mapped = 0;
  const clips = [];
  const spanMap: { start: number; end: number; mapped: number }[] = [];
  for (const range of ranges) {
    spanMap.push({ ...range, mapped });
    mapped += range.end - range.start;
    for (const entry of layout(project)) {
      const start = Math.max(entry.start, range.start);
      const end = Math.min(entry.end, range.end);
      if (start >= end) continue;
      clips.push({
        ...entry.clip, id: crypto.randomUUID(),
        inFrame: entry.clip.inFrame + start - entry.start, outFrame: entry.clip.inFrame + end - entry.start,
      });
    }
  }
  const layers = (project.layers ?? []).flatMap((layer) => spanMap.flatMap((range) => {
    const start = Math.max(layer.start, range.start);
    const end = Math.min(layer.end, range.end);
    if (end <= start) return [];
    const moved = { ...layer, id: crypto.randomUUID(), start: range.mapped + start - range.start, end: range.mapped + end - range.start };
    if (moved.kind === 'audio' || moved.kind === 'video') moved.inFrame += start - layer.start;
    if (moved.kind === 'text' || moved.kind === 'image') {
      const visual = layer as ImageLayer | TitleLayer;
      moved.transform = transformAt(visual, start);
      moved.keys = visual.keys?.filter((key) => key.frame > start && key.frame < end)
        .map((key) => ({ ...key, frame: key.frame - range.start + range.mapped }));
    }
    return [moved];
  }));
  return { ...project, tracks: [{ ...project.tracks[0], clips }], layers } satisfies Project;
}
