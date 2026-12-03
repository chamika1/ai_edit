import { FPS, type Project, layout, replaceClips } from './project';
import { type Animation, type CaptionStyle, type Look, type Ratio, type TitleLayer, type Transition, defaultTransform } from './studio';

interface StudioTemplate {
  label: string;
  detail: string;
  treatment: 'violet' | 'amber' | 'teal' | 'blue';
  title?: { text: string; color: string; y: number; scale: number; animation: Animation; seconds: number };
  ratio?: Ratio;
  captions?: CaptionStyle;
  transition?: Transition;
  sound?: boolean;
  look?: Look;
}

export const templates = {
  'clean-intro': {
    label: 'Clean opening', detail: 'A centered title that rises into frame.', treatment: 'violet',
    title: { text: 'Your video title', color: '#ffffff', y: 0, scale: 1, animation: 'rise', seconds: 3 },
  },
  'name-footer': {
    label: 'Name footer', detail: 'A compact lower third you can change in the Inspector.', treatment: 'teal',
    title: { text: 'Name · Role', color: '#eefcf7', y: 28, scale: .65, animation: 'rise', seconds: 4 },
  },
  'captioned-reel': {
    label: 'Captioned reel', detail: '9:16, karaoke captions, and short whip transitions with whooshes.', treatment: 'amber',
    ratio: '9:16', captions: 'karaoke', transition: 'whip', sound: true,
  },
  'chapter-break': {
    label: 'Cinematic chapter', detail: 'A fading chapter title and a softer color grade.', treatment: 'blue',
    title: { text: 'Chapter title', color: '#fff2df', y: 0, scale: .82, animation: 'fade', seconds: 4 },
    look: 'cinematic', transition: 'fade',
  },
  'jump-zoom': {
    label: 'Jump zoom', detail: 'Zoom transitions, word-pop captions, and transition audio.', treatment: 'violet',
    captions: 'pop', transition: 'zoom', sound: true,
  },
} satisfies Record<string, StudioTemplate>;

export type TemplateId = keyof typeof templates;
export const templateIds = Object.keys(templates) as TemplateId[];

export function applyTemplate(project: Project, id: TemplateId, frame: number, titleId: string) {
  const template: StudioTemplate = templates[id];
  const total = layout(project).at(-1)?.end ?? 0;
  if (!total || (template.title && (project.layers?.length ?? 0) >= 50)) return project;
  const next: Project = {
    ...project,
    ...(template.ratio ? { ratio: template.ratio } : {}),
    ...(template.captions ? { captionStyle: template.captions, captionsEnabled: true } : {}),
    ...(template.sound !== undefined ? { transitionSound: template.sound } : {}),
  };

  if (template.title) {
    const start = Math.min(Math.max(0, frame), total - 1);
    const title: TitleLayer = {
      id: titleId, kind: 'text', text: template.title.text, color: template.title.color, animation: template.title.animation,
      start, end: Math.min(total, start + template.title.seconds * FPS),
      transform: { ...defaultTransform, y: template.title.y, scale: template.title.scale },
    };
    next.layers = [...(project.layers ?? []), title];
  }
  if (!template.look && !template.transition) return next;
  return replaceClips(next, project.tracks[0].clips.map((clip, index) => ({
    ...clip, options: {
      ...clip.options,
      ...(template.look ? { look: template.look } : {}),
      ...(index && template.transition ? { transition: template.transition } : {}),
    },
  })));
}
