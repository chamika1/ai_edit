import type { CaptionStyle, ClipOptions, FrameFit, Layer, Ratio, Transcript } from './studio';

export const FPS = 30;
export const MAX_CLIPS = 50;
export const MAX_UPLOAD = 200 * 1024 * 1024;
export const MAX_FRAMES = 2 ** 31 - 1;

export interface Asset {
  id: string;
  name: string;
  frames: number;
  kind?: 'video' | 'image' | 'audio' | 'lut' | 'font';
  extension?: 'cube' | '3dl' | 'ttf' | 'otf';
  fontFamily?: string;
  attribution?: { author: string; license: string; licenseUrl: string; source: string };
  width?: number;
  height?: number;
  native?: boolean;
  alpha?: boolean;
}

export interface Clip {
  id: string;
  assetId: string;
  inFrame: number;
  outFrame: number;
  options?: ClipOptions;
}

export interface Project {
  version: 1;
  assets: Asset[];
  name?: string;
  goldenLine?: string;
  transitionSound?: boolean;
  ratio?: Ratio;
  frameFit?: FrameFit;
  captionStyle?: CaptionStyle;
  captionFontId?: string;
  captionsEnabled?: boolean;
  transcripts?: Record<string, Transcript>;
  layers?: Layer[];
  tracks: [{ id: 'v1'; type: 'video'; clips: Clip[] }];
}

export const emptyProject: Project = {
  version: 1,
  assets: [],
  tracks: [{ id: 'v1', type: 'video', clips: [] }],
};

export const lengthOf = (clip: Clip) => clip.outFrame - clip.inFrame;

export function layout(project: Project) {
  let start = 0;
  return project.tracks[0].clips.map((clip) => {
    const entry = { clip, start, end: start + lengthOf(clip) };
    start = entry.end;
    return entry;
  });
}

export function replaceClips(project: Project, clips: Clip[]): Project {
  return { ...project, tracks: [{ ...project.tracks[0], clips }] };
}

export function makeClip(asset: Asset): Clip {
  return { id: crypto.randomUUID(), assetId: asset.id, inFrame: 0, outFrame: asset.frames };
}

export function splitClip(project: Project, id: string, frame: number, rightId: string): Project {
  const entry = layout(project).find(({ clip }) => clip.id === id);
  if (!entry || frame <= entry.start || frame >= entry.end || project.tracks[0].clips.length >= MAX_CLIPS) {
    return project;
  }
  const cut = entry.clip.inFrame + frame - entry.start;
  return replaceClips(project, project.tracks[0].clips.flatMap((clip) =>
    clip.id === id ? [{ ...clip, outFrame: cut }, { ...clip, id: rightId, inFrame: cut }] : [clip],
  ));
}

export function trimClip(project: Project, id: string, inFrame: number, outFrame: number): Project {
  const clip = project.tracks[0].clips.find((candidate) => candidate.id === id);
  const asset = project.assets.find((candidate) => candidate.id === clip?.assetId);
  if (!clip || !asset || !Number.isInteger(inFrame) || !Number.isInteger(outFrame)
    || inFrame < 0 || outFrame > asset.frames || inFrame >= outFrame
    || (clip.inFrame === inFrame && clip.outFrame === outFrame)) return project;
  return replaceClips(project, project.tracks[0].clips.map((candidate) =>
    candidate.id === id ? { ...clip, inFrame, outFrame } : candidate,
  ));
}

export function timecode(frame: number) {
  const hours = Math.floor(frame / (FPS * 3600));
  const parts = [...(hours ? [hours] : []), Math.floor(frame / (FPS * 60)) % 60, Math.floor(frame / FPS) % 60, frame % FPS];
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
}

export function assetUrl(id: string, kind = 'video') {
  return `/api/assets/${id}/${kind}`;
}
