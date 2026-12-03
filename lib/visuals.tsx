import type { CSSProperties } from 'react';
import { fontStack } from './studio-fonts';
import { assetUrl, type Project } from './project';
import { projectCaptions, transformAt, type Cue, type ImageLayer, type TitleLayer, type CaptionStyle } from './studio';

export type VisualLayer = ImageLayer | TitleLayer;
export const captionLabels = { outline: 'Bold Outline', karaoke: 'Karaoke', pop: 'Word Pop', boxed: 'Soft Box' };

function Caption({ cue, style, frame, fontId }: { cue: Cue; style: CaptionStyle; frame: number; fontId?: string }) {
  const words = cue.words ?? cue.text.split(/\s+/).map((text, index, all) => ({
    text, start: cue.start + (cue.end - cue.start) * index / all.length,
    end: cue.start + (cue.end - cue.start) * (index + 1) / all.length,
  }));
  const current = words.findIndex((word) => word.start <= frame && frame < word.end);
  const common: CSSProperties = {
    position: 'absolute', left: '6%', right: '6%', bottom: '9%', textAlign: 'center',
    fontFamily: fontStack(fontId), fontSize: '5.2cqh', lineHeight: 1.42, fontWeight: 800, color: '#fff',
    textShadow: '0 .32cqh .6cqh #000', paintOrder: 'stroke fill', overflowWrap: 'anywhere',
    WebkitTextStroke: style === 'boxed' ? undefined : '.55cqh #141418',
  };
  const word = current >= 0 ? words[current] : words.findLast((item) => item.start <= frame) ?? words[0];
  const punch = word ? Math.max(1, 1.23 - Math.max(0, frame - word.start) * 0.044) : 1;

  return <div style={common} lang="si">
    {style === 'pop' ? <span style={{ display: 'inline-block', color: '#ffe64d', transform: `scale(${punch})` }}>{word?.text}</span>
      : style === 'karaoke' ? words.map((part, index) => <span key={index} style={{ color: index === current ? '#ffe64d' : undefined }}>{index ? ' ' : ''}{part.text}</span>)
        : style === 'boxed' ? <span style={{ background: '#15131ce8', borderRadius: '1.3cqh', padding: '.45cqh 1.5cqh', boxDecorationBreak: 'clone' }}>{cue.text}</span>
          : cue.text}
  </div>;
}

function VisualItem({ layer, frame, imageSources }: { layer: VisualLayer; frame: number; imageSources?: Record<string, string> }) {
  const transform = transformAt(layer, frame);
  const elapsed = frame - layer.start;
  const remaining = layer.end - frame;
  const progress = Math.min(1, elapsed / 10);
  const anim = layer.kind === 'text' ? layer.animation : 'none';
  const rise = anim === 'rise' ? (1 - progress) * 9 : 0;
  const pop = anim === 'pop' ? 0.72 + Math.sin(progress * Math.PI / 2) * .28 : 1;
  const fade = anim === 'fade' || anim === 'rise' ? Math.min(progress, remaining / 7, 1) : 1;
  const style: CSSProperties = {
    position: 'absolute',
    top: `${50 + transform.y + rise}%`, left: `${50 + transform.x}%`,
    transform: `translate(-50%, -50%) rotate(${transform.rotation}deg) scale(${transform.scale * pop})`,
    opacity: transform.opacity * fade, pointerEvents: 'none',
  };
  if (layer.kind === 'image') {
    return <img alt="" draggable={false} src={imageSources?.[layer.assetId] ?? assetUrl(layer.assetId, 'media')} style={{
      ...style, width: '34%', height: '42%', objectFit: 'contain',
      mixBlendMode: layer.blend,
      clipPath: layer.mask === 'circle' ? 'circle(45%)' : layer.mask === 'rectangle' ? 'inset(10% round 3%)' : undefined,
    }} />;
  }
  const graphemes = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(layer.text)];
  const text = anim === 'typewriter' ? graphemes.slice(0, Math.floor(elapsed / 2) + 1).map((part) => part.segment).join('') : layer.text;

  return <div style={{
    ...style, width: '85%', textAlign: 'center', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: layer.color,
    fontFamily: fontStack(layer.fontId), fontSize: '7.1cqh', lineHeight: 1.22, fontWeight: 800, letterSpacing: '-.02em', textShadow: '0 .3cqh .9cqh #0009',
  }}>{text}</div>;
}

export interface OverlayProps {
  cues: Cue[];
  layers: VisualLayer[];
  style: CaptionStyle;
  captionFontId?: string;
  imageSources?: Record<string, string>;
}

export function overlayProps(project: Project): OverlayProps {
  return {
    cues: projectCaptions(project),
    layers: (project.layers ?? []).filter((layer): layer is VisualLayer => layer.kind === 'text' || layer.kind === 'image'),
    style: project.captionStyle ?? 'outline', captionFontId: project.captionFontId,
  };
}

export function OverlayFrame({ cues, layers, style, captionFontId, imageSources, frame }: OverlayProps & { frame: number }) {
  const cue = cues.findLast((entry) => entry.start <= frame && frame < entry.end);
  return <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', containerType: 'size', fontFamily: 'Studio Sinhala, sans-serif', overflow: 'hidden' }}>
    {layers.filter((layer) => layer.start <= frame && frame < layer.end).map((layer) =>
      <VisualItem key={layer.id} layer={layer} frame={frame} imageSources={imageSources} />,
    )}
    {cue && <Caption cue={cue} style={style} frame={frame} fontId={captionFontId} />}
  </div>;
}
