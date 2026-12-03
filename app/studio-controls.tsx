'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { AudioLines, Captions, Film, ImagePlus, Layers, Sparkles, Type, Wand2 } from 'lucide-react';
import { assetUrl, type Asset, type Clip, type Project, FPS, layout, timecode } from '@/lib/project';
import {
  type Cue, type VideoLayer, type Layer, type LayerKind, type Transcript, type Transform, type TitleLayer,
  animations, clipBounds, looks, masks, projectCaptions, styles, transformAt, transitions, videoBlends,
} from '@/lib/studio';
import { type TemplateId } from '@/lib/templates';
import { TemplateLibrary } from './template-library';
import { AssetSources } from './asset-sources';
import { Button } from '@/components/ui/button';
import { singlishToSinhala } from '@/lib/singlish';
import { captionLabels } from '@/lib/visuals';
import { fontStack } from '@/lib/studio-fonts';

export interface Settings { claude: boolean; gemini: boolean; references: boolean; googleStt: boolean; deepseek: boolean }
export type RunJob = <T>(label: string, work: () => Promise<T>) => Promise<T | undefined>;
export type Mode = 'quick' | 'auto' | 'review';
export interface Proposal { project: Project; changed: boolean; summary: string }

export const layerNames: Record<LayerKind, string> = { video: 'B-roll', text: 'Text', image: 'Overlays', audio: 'Audio', adjustment: 'Effects' };
export const layerIcons = { video: Film, text: Type, image: ImagePlus, audio: AudioLines, adjustment: Layers };
const pretty = (value: string) => value[0].toUpperCase() + value.slice(1);

export async function post<T>(route: string, data: unknown): Promise<T> {
  const response = await fetch(`/api/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || 'Request could not be completed.');
  return json;
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 20_000);
}

export function ClipEffects({ clip, luts, disabled, onChange, onFaces, onBeats }: {
  clip: Clip; luts: Asset[]; disabled: boolean; onChange: (options: NonNullable<Clip['options']>) => void;
  onFaces: () => void; onBeats: () => void;
}) {
  const [consent, setConsent] = useState(false);
  const options = clip.options ?? {};
  const ids = [...new Set((options.faces ?? []).map(({ id }) => id))].slice(0, 20);
  return <fieldset className="studio-form" disabled={disabled}>
    <legend>Clip effects</legend>
    <label>Color preset<select value={options.look ?? 'original'} onChange={(event) => onChange({ look: event.target.value as NonNullable<Clip['options']>['look'] })}>
      {looks.map((look) => <option key={look} value={look}>{pretty(look)}</option>)}
    </select></label>
    <label>Color LUT<select aria-label="Clip Color LUT" value={options.lutId ?? ''} onChange={(event) => onChange({ lutId: event.target.value || undefined })}>
      <option value="">None</option>{luts.map((lut) => <option key={lut.id} value={lut.id}>{lut.name}</option>)}
    </select></label>
    {options.lutId && <small>Use Render preview to check the LUT.</small>}
    <label>Transition in<select value={options.transition ?? 'cut'} onChange={(event) => onChange({ transition: event.target.value as NonNullable<Clip['options']>['transition'] })}>
      {transitions.map((transition) => <option key={transition} value={transition}>{pretty(transition)}</option>)}
    </select></label>
    <label>Dialogue volume <input type="range" min="0" max="1" step=".05" value={options.volume ?? 1} onChange={(event) => onChange({ volume: Number(event.target.value) })} /></label>
    <label className="check"><input type="checkbox" checked={Boolean(options.denoise)} onChange={(event) => onChange({ denoise: event.target.checked })} /> Voice cleanup</label>
    <label className="check"><input type="checkbox" checked={Boolean(options.reframe)} onChange={(event) => onChange({ reframe: event.target.checked })} /> Fill frame / track subject</label>
    <label>Subject background<select value={options.background ?? 'keep'} onChange={(event) => onChange({
      background: event.target.value === 'keep' ? undefined : event.target.value as 'remove' | 'blur',
    })}>
      <option value="keep">Keep</option><option value="blur">Blur background</option><option value="remove">Replace with black</option>
    </select></label>
    <label className="check"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> I have permission to process faces</label>
    <Button variant="outline" className="secondary" disabled={!consent} onClick={onFaces}>Track faces</Button>
    {options.faces && <small>{ids.length ? `${ids.length} face tracks found` : 'No frontal faces detected'}</small>}
    {!!ids.length && <>
      <label>Face effect<select value={options.blur ?? 'off'} onChange={(event) => onChange({ blur: event.target.value === 'off' ? undefined : event.target.value as 'blur' | 'pixelate' })}>
        <option value="off">Off</option><option value="blur">Feathered blur</option><option value="pixelate">Pixelate</option>
      </select></label>
      <label>Blur selection<select value={options.blurIds?.[0] ?? 'all'} onChange={(event) => onChange({ blurIds: event.target.value === 'all' ? undefined : [Number(event.target.value)] })}>
        <option value="all">All faces</option>{ids.map((id) => <option key={id} value={id}>Face {id}</option>)}
      </select></label>
      <label>Reframe subject<select value={options.subject ?? 'auto'} onChange={(event) => onChange({ subject: event.target.value === 'auto' ? undefined : Number(event.target.value) })}>
        <option value="auto">First detected face</option>{ids.map((id) => <option key={id} value={id}>Face {id}</option>)}
      </select></label>
    </>}
    <Button variant="outline" className="secondary" onClick={onBeats}>Split at audio beats</Button>
  </fieldset>;
}

export function LayerInspector({ layer, asset, assets, frame, disabled, change, remove, onBeats }: {
  layer: Layer; asset?: Asset; assets: Asset[]; frame: number; disabled: boolean; change: (layer: Layer) => void;
  remove: () => void; onBeats?: () => void;
}) {
  const [error, setError] = useState('');
  const isVisual = layer.kind === 'text' || layer.kind === 'image';
  const current = isVisual ? transformAt(layer, frame) : layer.kind === 'video' ? layer.transform : undefined;

  function updateTransform(next: Transform) {
    if (layer.kind === 'video') { change({ ...layer, transform: next }); return; }
    if (layer.kind !== 'text' && layer.kind !== 'image') return;
    const existing = layer.keys?.find((key) => key.frame === frame);
    change(existing ? { ...layer, keys: layer.keys?.map((key) => key.frame === frame ? { ...next, frame } : key) } : { ...layer, transform: next });
  }
  function timing(start: number, end: number) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > 2 ** 31 - 1
      || ((layer.kind === 'audio' || layer.kind === 'video') && asset && end - start + layer.inFrame > asset.frames)) {
      setError('Use a valid range within the media duration.');
      return;
    }
    setError('');
    const changed = { ...layer, start, end };
    if (changed.kind === 'text' || changed.kind === 'image') changed.keys = changed.keys?.filter((key) => key.frame >= start && key.frame < end);
    change(changed);
  }

  return <fieldset className="studio-form" disabled={disabled}>
    <legend>{layer.kind === 'text' ? 'Title layer' : asset?.name ?? layerNames[layer.kind]}</legend>
    <div className="trim-fields">
      <label>Start (s)<input key={layer.start} type="number" step=".033" min="0" defaultValue={(layer.start / FPS).toFixed(3)}
        onBlur={(event) => timing(Math.round(Number(event.target.value) * FPS), layer.end)} /></label>
      <label>End (s)<input key={layer.end} type="number" step=".033" min="0" defaultValue={(layer.end / FPS).toFixed(3)}
        onBlur={(event) => timing(layer.start, Math.round(Number(event.target.value) * FPS))} /></label>
    </div>
    {error && <small className="field-error">{error}</small>}
    {layer.kind === 'text' && <>
      <label>Title text<textarea key={layer.text} defaultValue={layer.text} maxLength={400} onBlur={(event) => {
        if (event.target.value.trim() && event.target.value !== layer.text) change({ ...layer, text: event.target.value });
      }} /></label>
      <label>Title font<select value={layer.fontId ?? ''} onChange={(event) => change({ ...layer, fontId: event.target.value || undefined })}>
        <option value="">Studio Sinhala</option>{assets.filter((item) => item.kind === 'font').map((font) => <option key={font.id} value={font.id}>{font.fontFamily || font.name}</option>)}
      </select></label>
      <label>Color<input type="color" value={layer.color} onChange={(event) => change({ ...layer, color: event.target.value })} /></label>
      <label>Animation<select value={layer.animation} onChange={(event) => change({ ...layer, animation: event.target.value as TitleLayer['animation'] })}>
        {animations.map((animation) => <option key={animation} value={animation}>{pretty(animation)}</option>)}
      </select></label>
    </>}
    {layer.kind === 'image' && <>
      <label>Mask<select value={layer.mask ?? 'none'} onChange={(event) => change({ ...layer, mask: event.target.value as typeof masks[number] })}>
        {masks.map((mask) => <option key={mask} value={mask}>{mask === 'chroma' ? 'Green chroma key' : pretty(mask)}</option>)}
      </select></label>
      <label>Blend with other graphics<select value={layer.blend ?? 'normal'} onChange={(event) => change({ ...layer, blend: event.target.value as 'normal' | 'multiply' | 'screen' })}>
        <option value="normal">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option>
      </select></label>
    </>}
    {layer.kind === 'video' && <>
      <label>Overlay blend<select aria-label="Overlay blend" value={layer.blend ?? 'normal'} onChange={(event) => change({ ...layer, blend: event.target.value as typeof videoBlends[number] })}>
        {videoBlends.map((blend) => <option key={blend} value={blend}>{pretty(blend)}</option>)}
      </select></label>
      {layer.blend && layer.blend !== 'normal' ? <small>This blend fills the output canvas.</small> :
        <label className="check"><input type="checkbox" checked={Boolean(layer.fullFrame)} onChange={(event) => change({
          ...layer, fullFrame: event.target.checked, transform: { ...layer.transform, x: 0, y: 0, scale: 1, rotation: 0 },
        })} /> Full canvas overlay</label>}
      {asset?.alpha && <small>Transparency is available in Normal blend mode.</small>}
    </>}
    {current && <>
      {([
        ['x', 'Position X', -90, 90, 1], ['y', 'Position Y', -90, 90, 1], ['scale', 'Scale', .1, 4, .05],
        ['rotation', 'Rotation', -180, 180, 1], ['opacity', 'Opacity', 0, 1, .05],
      ] as const).filter(([key]) => layer.kind !== 'video' || !layer.blend || layer.blend === 'normal' || key === 'opacity').map(([key, label, minimum, maximum, step]) =>
        <label key={key}>{label}<input type="range" min={minimum} max={maximum} step={step} value={current[key]} onChange={(event) => updateTransform({ ...current, [key]: Number(event.target.value) })} /></label>,
      )}
      {isVisual && <Button variant="outline" className="secondary" disabled={frame < layer.start || frame >= layer.end || (layer.keys?.length ?? 0) >= 16}
        onClick={() => change({ ...layer, keys: [...(layer.keys ?? []).filter((key) => key.frame !== frame), { frame, ...current }].sort((a, b) => a.frame - b.frame) })}>
        Set keyframe at playhead
      </Button>}
      {isVisual && !!layer.keys?.length && <Button variant="outline" className="secondary" onClick={() => change({ ...layer, keys: undefined })}>Clear keyframes ({layer.keys.length})</Button>}
    </>}
    {layer.kind === 'audio' && <>
      <label>Volume<input type="range" min="0" max="1" step=".05" value={layer.volume} onChange={(event) => change({ ...layer, volume: Number(event.target.value) })} /></label>
      <label className="check"><input type="checkbox" checked={Boolean(layer.denoise)} onChange={(event) => change({ ...layer, denoise: event.target.checked })} /> Voice cleanup</label>
      {onBeats && <Button variant="outline" className="secondary" onClick={onBeats}>Split video at music beats</Button>}
    </>}
    {layer.kind === 'adjustment' && <>
      <label>Color preset<select value={layer.look} onChange={(event) => change({ ...layer, look: event.target.value as typeof looks[number] })}>
        {looks.map((look) => <option key={look} value={look}>{pretty(look)}</option>)}
      </select></label>
      <label>Color LUT<select value={layer.lutId ?? ''} onChange={(event) => change({ ...layer, lutId: event.target.value || undefined })}>
        <option value="">None</option>{assets.filter((item) => item.kind === 'lut').map((lut) => <option key={lut.id} value={lut.id}>{lut.name}</option>)}
      </select></label>
      {layer.lutId && <small>Use Render preview to check the LUT.</small>}
    </>}
    <Button variant="outline" className="secondary danger" onClick={remove}>Remove layer</Button>
  </fieldset>;
}

function srtTime(frames: number) {
  const ms = Math.round(frames / FPS * 1000);
  const parts = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60];
  return parts.map((part) => String(part).padStart(2, '0')).join(':') + ',' + String(ms % 1000).padStart(3, '0');
}

export function CaptionsPanel({ project, asset, frame, cueSelection, disabled, claude, google, gemini, deepseek, edit, seek, run }: {
  project: Project; asset?: Asset; frame: number; cueSelection?: { assetId: string; id: string }; disabled: boolean; claude: boolean; google: boolean; gemini: boolean; deepseek: boolean;
  edit: (project: Project) => void; seek: (frame: number) => void; run: RunJob;
}) {
  const [language, setLanguage] = useState('si');
  const [target, setTarget] = useState('English');
  const [selectedCue, setSelectedCue] = useState('');
  const [engine, setEngine] = useState<'auto' | 'google' | 'gemini' | 'whisper'>('auto');
  const [page, setPage] = useState(0);
  const [polish, setPolish] = useState(true);
  const [typing, setTyping] = useState<'unicode' | 'singlish'>('unicode');
  const transcript = asset ? project.transcripts?.[asset.id] : undefined;
  const cues = transcript?.cues ?? [];
  const pageCount = Math.max(1, Math.ceil(cues.length / 80));
  const pageIndex = Math.min(page, pageCount - 1);
  const visible = cues.slice(pageIndex * 80, (pageIndex + 1) * 80);
  const current = cues.find((cue) => cue.id === selectedCue);
  const timelineCues = useMemo(() => projectCaptions({ ...project, captionsEnabled: true }), [project]);
  const captionStyle = project.captionStyle ?? 'outline';
  const handledCue = useRef<typeof cueSelection>(undefined);
  const captionEditor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!transcript || !asset || cueSelection?.assetId !== asset.id || handledCue.current === cueSelection) return;
    const index = transcript.cues.findIndex((cue) => cue.id === cueSelection.id);
    if (index < 0) return;
    handledCue.current = cueSelection;
    setPage(Math.floor(index / 80));
    setSelectedCue(cueSelection.id);
    const frameRequest = requestAnimationFrame(() => captionEditor.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frameRequest);
  }, [asset, cueSelection, transcript]);

  function store(next: Transcript) {
    if (asset) edit({ ...project, transcripts: { ...project.transcripts, [asset.id]: next }, captionsEnabled: true });
  }
  async function generate(all: boolean) {
    const ids = all ? [...new Set(project.tracks[0].clips.map((clip) => clip.assetId))] : asset ? [asset.id] : [];
    const result = await run('Transcribing speech…', async () => {
      const transcripts = { ...project.transcripts };
      for (const assetId of ids) {
        const { id } = await post<{ id: string }>('captions', { assetId, language: language.trim().toLowerCase() || 'auto', queued: true, provider: engine, polish: deepseek && polish });
        const { result } = await waitForJob<Transcript>(id);
        if (result) transcripts[assetId] = result;
      }
      return transcripts;
    });
    if (result) edit({ ...project, transcripts: result, captionsEnabled: true });
  }
  async function rewrite(task: 'polish' | 'translate') {
    const result = await run(task === 'polish' ? 'Polishing captions with DeepSeek…' : 'Translating captions…', async () => {
      const lines: string[] = [];
      for (let start = 0; start < cues.length; start += 35) {
        const response = await post<{ lines: string[] }>('caption-text', {
          task, language: target, lines: cues.slice(start, start + 35).map((cue) => cue.text),
        });
        lines.push(...response.lines);
      }
      return lines;
    });
    if (result && transcript) {
      store({ ...transcript, ...(task === 'polish' ? { polished: true, polishWarning: undefined } : {}), cues: cues.map((cue, index) => {
        const text = result[index];
        if (text === cue.text) return cue;
        const tokens = text.trim().split(/\s+/);
        return {
          ...cue, text,
          words: task === 'polish' && cue.words?.length === tokens.length
            ? cue.words.map((word, index) => ({ ...word, text: tokens[index] })) : undefined,
        };
      }) });
    }
  }
  function jump(cue: Cue) {
    setSelectedCue(cue.id);
    const entry = layout(project).find(({ clip }) => clip.assetId === asset?.id && clip.inFrame < cue.end && clip.outFrame > cue.start);
    if (entry) seek(entry.start + Math.max(0, cue.start - entry.clip.inFrame));
  }

  return <fieldset className="studio-form" disabled={disabled}>
    <legend><Captions size={15} /> Auto captions</legend>
    <label>Speech engine<select aria-label="Speech engine" value={engine} onChange={(event) => {
      const value = event.target.value as typeof engine;
      setEngine(value);
      if (value === 'google') setLanguage('si');
    }}>
      <option value="auto">Automatic</option>
      <option value="google" disabled={!google}>Google Speech-to-Text (Sinhala)</option>
      <option value="gemini" disabled={!gemini}>Gemini 3.5 Transcribe</option>
      <option value="whisper">Whisper (local)</option>
    </select></label>
    <label>Speech language<input disabled={engine === 'google' || engine === 'gemini'} aria-label="Speech language" list="speech-languages" value={engine === 'gemini' ? 'auto' : language} maxLength={5} onChange={(event) => setLanguage(event.target.value)} />
      <datalist id="speech-languages"><option value="si">Sinhala</option><option value="auto">Auto-detect</option><option value="en">English</option><option value="ta">Tamil</option><option value="hi">Hindi</option></datalist>
    </label>
    <label className="check"><input type="checkbox" checked={polish && deepseek} disabled={!deepseek}
      onChange={(event) => setPolish(event.target.checked)} /> Polish Sinhala automatically with DeepSeek</label>
    <Button variant="default" className="primary subsection-primary" disabled={!asset} onClick={() => void generate(false)}>Generate for clip</Button>
    <Button variant="outline" className="secondary" disabled={!project.tracks[0].clips.length} onClick={() => void generate(true)}>Generate for timeline</Button>
    <div className="caption-style-control">
      <label>Caption style<select aria-label="Caption style" value={captionStyle} onChange={(event) => edit({ ...project, captionStyle: event.target.value as typeof styles[number] })}>
        {styles.map((style) => <option key={style} value={style}>{captionLabels[style]}</option>)}
      </select></label>
      <div className="caption-sample" data-caption-style={captionStyle}
        style={{ '--sample-font': fontStack(project.captionFontId) } as CSSProperties}
        aria-label={`${captionLabels[captionStyle]} sample`}>
        <span key={captionStyle}><span lang="si">සිංහල</span>{captionStyle !== 'pop' && ' captions'}</span>
      </div>
    </div>
    <label>Caption font<select aria-label="Caption font" value={project.captionFontId ?? ''} onChange={(event) => edit({ ...project, captionFontId: event.target.value || undefined })}>
      <option value="">Studio Sinhala</option>{project.assets.filter((item) => item.kind === 'font').map((font) => <option key={font.id} value={font.id}>{font.fontFamily || font.name}</option>)}
    </select></label>
    <label className="check"><input type="checkbox" checked={project.captionsEnabled !== false} onChange={(event) => edit({ ...project, captionsEnabled: event.target.checked })} /> Show captions</label>
    <Button variant="outline" className="secondary" disabled={!timelineCues.length} onClick={() => {
      const srt = timelineCues.map((cue, index) => `${index + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.text}`).join('\n\n');
      download(new Blob([srt + '\n'], { type: 'application/x-subrip;charset=utf-8' }), 'ai-edit-captions.srt');
    }}>Download SRT</Button>
    {asset && <Button variant="outline" className="secondary" onClick={() => {
      const entry = layout(project).find(({ clip, start, end }) => clip.assetId === asset.id && start <= frame && frame < end);
      const start = entry ? entry.clip.inFrame + frame - entry.start : 0;
      const id = crypto.randomUUID();
      store({ language, cues: [...cues, { id, text: 'සිංහල කැප්ෂන්', start, end: Math.min(asset.frames, start + 75) }].sort((a, b) => a.start - b.start) });
      setSelectedCue(id);
    }}>Add caption manually</Button>}
    {!!cues.length && <>
      {transcript?.polished && <small>Mixed Sinhala / English · polished</small>}
      {transcript?.polishWarning && <small className="field-error">{transcript.polishWarning}</small>}
      {transcript?.provider && <small>{{ google: 'Google Speech-to-Text · Sinhala', gemini: 'Gemini 3.5 Transcribe', whisper: 'Local Whisper' }[transcript.provider]} · {cues.length} captions</small>}
      {pageCount > 1 && <div className="two-actions">
        <Button variant="outline" className="secondary" disabled={pageIndex === 0} onClick={() => setPage(pageIndex - 1)}>Previous</Button>
        <small>{pageIndex + 1} / {pageCount}</small>
        <Button variant="outline" className="secondary" disabled={pageIndex + 1 >= pageCount} onClick={() => setPage(pageIndex + 1)}>Next</Button>
      </div>}
      <label>Edit a line<select aria-label="Caption line" value={current?.id ?? ''} onChange={(event) => {
        const cue = cues.find((item) => item.id === event.target.value); if (cue) jump(cue);
      }}>
        <option value="">Choose caption</option>{visible.map((cue) => <option key={cue.id} value={cue.id}>{timecode(cue.start)} · {cue.text}</option>)}
      </select></label>
      <label>Typing mode<select value={typing} onChange={(event) => setTyping(event.target.value as typeof typing)}>
        <option value="unicode">Unicode text</option><option value="singlish">Singlish keyboard</option>
      </select></label>
      {current && transcript && asset && <div ref={captionEditor}>
        <CueFields key={`${current.id}-${current.text}-${current.start}-${current.end}`} cue={current} limit={asset.frames} typing={typing} save={(cue) => {
          store({ ...transcript, cues: cues.map((item) => item.id === cue.id ? cue : item).sort((a, b) => a.start - b.start) });
        }} remove={() => store({ ...transcript, cues: cues.filter((item) => item.id !== current.id) })} />
      </div>}
      <Button variant="outline" className="secondary" disabled={!deepseek} onClick={() => void rewrite('polish')}>Polish with DeepSeek</Button>
      {!deepseek && <small>Configure DeepSeek in provider settings to polish caption text.</small>}
      <label>Translate to<input value={target} maxLength={80} onChange={(event) => setTarget(event.target.value)} /></label>
      <Button variant="outline" className="secondary" disabled={!claude || !target.trim()} onClick={() => void rewrite('translate')}>Translate captions</Button>
    </>}
  </fieldset>;
}

function CueFields({ cue, limit, typing, save, remove }: {
  cue: Cue; limit: number; typing: 'unicode' | 'singlish'; save: (cue: Cue) => void; remove: () => void;
}) {
  const [text, setText] = useState(cue.text);
  const [start, setStart] = useState((cue.start / FPS).toFixed(3));
  const [end, setEnd] = useState((cue.end / FPS).toFixed(3));
  const a = Math.round(Number(start) * FPS);
  const b = Math.round(Number(end) * FPS);
  return <div className="studio-form cue-fields">
    <label>Caption text<textarea value={text} maxLength={600} onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (typing !== 'singlish' || event.nativeEvent.isComposing || ![' ', 'Tab'].includes(event.key)) return;
        const input = event.currentTarget;
        const caret = input.selectionStart;
        if (caret !== input.selectionEnd) return;
        const value = input.value;
        const before = value.slice(0, caret);
        const token = /\\?[A-Za-z][A-Za-z0-9_'\-]*[.,!?]?$/.exec(before);
        if (!token) return;
        const rewritten = before.slice(0, token.index) + singlishToSinhala(token[0]);
        const plusSpace = event.key === ' ' ? ' ' : '';
        if (event.key === ' ') event.preventDefault();
        const next = (rewritten + plusSpace + value.slice(caret)).slice(0, 600);
        if (event.key === ' ') {
          flushSync(() => setText(next));
          const destination = Math.min(rewritten.length + 1, next.length);
          input.setSelectionRange(destination, destination);
        } else {
          setText(next);
        }
      }} /></label>
    {typing === 'singlish' && <small>Type a Singlish word and press Space. Prefix an English word with a backslash to keep its spelling.</small>}
    <div className="trim-fields">
      <label>In (s)<input type="number" value={start} onChange={(event) => setStart(event.target.value)} /></label>
      <label>Out (s)<input type="number" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
    </div>
    <Button variant="outline" className="secondary" disabled={!text.trim() || !start || !end || a < 0 || b > limit || b <= a}
      onClick={() => save({ ...cue, text: text.trim(), start: a, end: b, words: text.trim() === cue.text && a === cue.start && b === cue.end ? cue.words : undefined })}>Save caption</Button>
    <Button variant="outline" className="secondary danger" onClick={remove}>Delete caption</Button>
  </div>;
}

export function AgentPanel({ project, options, disabled, edit, propose, run }: {
  project: Project; options: Settings; disabled: boolean;
  edit: (project: Project) => void; propose: (proposal: Proposal) => void; run: RunJob;
}) {
  const [mode, setMode] = useState<Mode>('quick');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState(project.goldenLine ?? '');
  const [ids, setIds] = useState<string[]>([]);
  const [links, setLinks] = useState('');
  const [permission, setPermission] = useState(false);
  const [facePermission, setFacePermission] = useState(false);
  useEffect(() => { setStyle(project.goldenLine ?? ''); }, [project.goldenLine]);
  const hasVideo = project.tracks[0].clips.length > 0;

  async function request(action?: 'silence' | 'fillers') {
    const result = await run(action ? 'Finding cuts…' : 'Claude is planning…', async () => {
      const body = { project: { ...project, goldenLine: style }, mode, prompt, action };
      if (action) return post<Proposal>('agent', body);
      const { id } = await post<{ id: string }>('agent', { ...body, queued: true, faces: facePermission });
      return (await waitForJob<Proposal>(id)).result;
    });
    if (result) propose(result);
  }
  async function learn() {
    const result = await run('Analyzing reference style…', () => post<{ style: string }>('references', {
      assets: ids, links: links.split(/\n/).map((line) => line.trim()).filter(Boolean), permission,
    }));
    if (result) edit({ ...project, goldenLine: result.style });
  }
  return <fieldset className="studio-form" disabled={disabled}>
    <legend><Sparkles size={16} /> Editing agent</legend>
    {!options.claude && <small>Set ANTHROPIC_API_KEY to enable Claude.</small>}
    <label>Mode<select value={mode} onChange={(event) => setMode(event.target.value as Mode)}>
      <option value="quick">Quick edit</option><option value="auto">Auto-edit</option><option value="review">Review</option>
    </select></label>
    <label>Editing request<textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={1800}
      placeholder="Make a vertical reel with slay Film, bold captions and a short rain sound under the intro." /></label>
    <small>Claude can use imported assets, built-in looks and templates, and search Wikimedia Commons for stock media.</small>
    <label className="check"><input type="checkbox" checked={facePermission} onChange={(event) => setFacePermission(event.target.checked)} /> Allow face tracking if requested</label>
    <Button variant="default" className="primary subsection-primary" disabled={!hasVideo || !prompt.trim() || !options.claude} onClick={() => void request()}><Sparkles size={15} /> Run Claude</Button>
    <div className="two-actions"><Button variant="outline" className="secondary" disabled={!hasVideo} onClick={() => void request('silence')}>Cut silence</Button>
      <Button variant="outline" className="secondary" disabled={!hasVideo || !Object.keys(project.transcripts ?? {}).length} onClick={() => void request('fillers')}>Cut fillers</Button></div>
    <label>Golden line<textarea maxLength={1500} value={style} placeholder="Describe your pacing, type, colors, and transitions."
      onChange={(event) => setStyle(event.target.value)} onBlur={() => { if (style !== (project.goldenLine ?? '')) edit({ ...project, goldenLine: style }); }} /></label>
    <details>
      <summary>Learn from references</summary>
      <label className="reference-select">Reference videos<select multiple size={4} value={ids} onChange={(event) => setIds([...event.target.selectedOptions].map((item) => item.value).slice(0, 5))}>
        {project.assets.filter((asset) => !asset.kind || asset.kind === 'video').map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select></label>
      {options.references && <label>YouTube links<textarea value={links} onChange={(event) => setLinks(event.target.value)} placeholder="One permitted link per line" /></label>}
      <label className="check"><input type="checkbox" checked={permission} onChange={(event) => setPermission(event.target.checked)} /> I have permission to analyze these references</label>
      <Button variant="outline" className="secondary" disabled={!options.claude || !permission || (!ids.length && !links.trim())} onClick={() => void learn()}>Learn style</Button>
    </details>
  </fieldset>;
}

export function CreatePanel({ disabled, gemini, run, addAsset, addLayer, applyTemplate }: {
  disabled: boolean; gemini: boolean; run: RunJob;
  addAsset: (asset: Asset, imported: boolean) => void; addLayer: (kind: 'text' | 'adjustment', footer?: boolean) => void; applyTemplate: (id: TemplateId) => void;
}) {
  const [text, setText] = useState('');
  const [voice, setVoice] = useState('Kore');
  const [direction, setDirection] = useState('');
  const [prompt, setPrompt] = useState('');
  const [ratio, setRatio] = useState('16:9');
  async function create(artwork: boolean) {
    const result = await run(artwork ? 'Generating artwork…' : 'Generating voiceover…', () =>
      post<Asset>(artwork ? 'images' : 'voice', artwork ? { prompt, ratio } : { text, voice, direction }));
    if (result) addAsset(result, true);
  }
  return <fieldset className="studio-form" disabled={disabled}>
    <legend><Wand2 size={16} /> Create</legend>
    <Button variant="outline" className="secondary" onClick={() => addLayer('text')}><Type size={16} /> Add title</Button>
    <Button variant="outline" className="secondary" onClick={() => addLayer('text', true)}><Film size={16} /> Add footer / lower third</Button>
    <Button variant="outline" className="secondary" onClick={() => addLayer('adjustment')}><Layers size={16} /> Add adjustment layer</Button>
    {!gemini && <small>Set GEMINI_API_KEY to enable voice and image generation.</small>}
    <TemplateLibrary disabled={disabled} apply={applyTemplate} />
    <AssetSources />
    <details open>
      <summary>Gemini voiceover</summary>
      <label>Voiceover script<textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={2500} placeholder="ඔබේ script එක මෙතැන ලියන්න" /></label>
      <label>Voice<select value={voice} onChange={(event) => setVoice(event.target.value)}>
        {['Kore', 'Puck', 'Charon', 'Aoede', 'Zephyr', 'Leda', 'Orus'].map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <label>Delivery<input value={direction} maxLength={250} placeholder="Warm, energetic, conversational" onChange={(event) => setDirection(event.target.value)} /></label>
      <Button variant="outline" className="secondary" disabled={!gemini || !text.trim()} onClick={() => void create(false)}>Generate voiceover</Button>
    </details>
    <details>
      <summary>Nano Banana artwork</summary>
      <label>Artwork prompt<textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={1500} placeholder="Describe a B-roll image or footer graphic" /></label>
      <label>Image ratio<select value={ratio} onChange={(event) => setRatio(event.target.value)}><option>16:9</option><option>9:16</option><option>1:1</option></select></label>
      <Button variant="outline" className="secondary" disabled={!gemini || !prompt.trim()} onClick={() => void create(true)}>Generate image</Button>
    </details>
  </fieldset>;
}

export function AudioPreview({ project, frame, playing, muted }: { project: Project; frame: number; playing: boolean; muted: boolean }) {
  return (project.layers ?? []).filter((layer) => layer.kind === 'audio').map((layer) => <SyncedSound key={layer.id} layer={layer} frame={frame} playing={playing} muted={muted} />);
}

function SyncedSound({ layer, frame, playing, muted }: {
  layer: Extract<Layer, { kind: 'audio' }>; frame: number; playing: boolean; muted: boolean;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    audio.volume = clipBounds(layer.volume, 0, 1);
    audio.muted = muted;
    const active = frame >= layer.start && frame < layer.end;
    if (!active || !playing) {
      audio.pause();
      return;
    }
    const position = (layer.inFrame + frame - layer.start) / FPS;
    if (Math.abs(audio.currentTime - position) > .22 || audio.paused) audio.currentTime = position;
    if (audio.paused) void audio.play().catch(() => undefined);
  }, [layer, frame, playing, muted]);
  return <audio ref={ref} src={`/api/assets/${layer.assetId}/media`} preload="metadata" />;
}

export async function waitForJob<T>(id: string): Promise<{ result?: T; download?: string }> {
  for (;;) {
    const response = await fetch(`/api/jobs/${id}`, { cache: 'no-store' });
    const state = await response.json();
    if (!response.ok || state.status === 'failed') throw new Error(state.error || 'Job failed.');
    if (state.status === 'complete') return state;
    await new Promise((resolve) => setTimeout(resolve, 900));
  }
}

export function ReelsPanel({ project, selected, settings, disabled, run, propose }: {
  project: Project; selected?: Asset; settings: Settings; disabled: boolean; run: RunJob; propose: (proposal: Proposal) => void;
}) {
  const [mode, setMode] = useState<'file' | 'link'>('file');
  const [choice, setChoice] = useState('');
  const [link, setLink] = useState('');
  const [allowed, setAllowed] = useState(false);
  const [duration, setDuration] = useState('30');
  const [language, setLanguage] = useState('si');
  const [style, setStyle] = useState('fast');
  const [notes, setNotes] = useState('');
  const [direct, setDirect] = useState(true);
  const videos = project.assets.filter((asset) => !asset.kind || asset.kind === 'video');
  const assetId = choice || selected?.id || videos[0]?.id || '';
  async function make() {
    const result = await run('Building a reel from your footage…', async () => {
      const { id } = await post<{ id: string }>('reels', {
        project, duration: Number(duration), language, style, prompt: notes, useClaude: direct && settings.claude,
        ...(mode === 'link' ? { link, permission: allowed } : { assetId }),
      });
      return (await waitForJob<Proposal>(id)).result;
    });
    if (result) propose(result);
  }
  return <fieldset className="studio-form reel-panel" disabled={disabled}>
    <legend><Film size={16} /> Smart Reels</legend>
    <small>Find highlights and turn them into a vertical reel with animated captions and transition audio.</small>
    <label>Source<select aria-label="Source" value={mode} onChange={(event) => setMode(event.target.value as 'file' | 'link')}>
      <option value="file">Media library</option><option value="link" disabled={!settings.references}>YouTube or Facebook link</option>
    </select></label>
    {mode === 'link' ? <>
      <label>Video link<input type="url" maxLength={500} value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://" /></label>
      <label className="check"><input type="checkbox" checked={allowed} onChange={(event) => setAllowed(event.target.checked)} /> I have permission to download and edit this video</label>
    </> : <label>Source video<select value={assetId} onChange={(event) => setChoice(event.target.value)}>
      {!videos.length && <option value="">Import a source video</option>}
      {videos.map((video) => <option key={video.id} value={video.id}>{video.name}</option>)}
    </select></label>}
    <label>Target seconds<input type="number" min="5" max="180" value={duration} onChange={(event) => setDuration(event.target.value)} /></label>
    <label>Speech language<input value={language} onChange={(event) => setLanguage(event.target.value)} maxLength={5} placeholder="si, en, ta or auto" /></label>
    <label>Reel preset<select value={style} onChange={(event) => setStyle(event.target.value)}>
      <option value="fast">Fast social</option><option value="clean">Clean talk</option><option value="cinematic">Cinematic</option>
    </select></label>
    <label>Highlight preference<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={800}
      placeholder="Focus on the reveal and the strongest reaction." /></label>
    <label className="check"><input type="checkbox" checked={direct && settings.claude} disabled={!settings.claude} onChange={(event) => setDirect(event.target.checked)} /> Choose the hook with Claude</label>
    <Button variant="default" className="primary subsection-primary" onClick={() => void make()}
      disabled={(mode === 'link' ? !link.trim() || !allowed : !assetId) || Number(duration) < 5 || Number(duration) > 180}>
      <Sparkles size={15} /> Create reel draft
    </Button>
  </fieldset>;
}


export function VideoOverlayPreview({ project, assets, frame, playing }: { project: Project; assets: Map<string, Asset>; frame: number; playing: boolean }) {
  return (project.layers ?? []).filter((layer) => layer.kind === 'video' && layer.start <= frame && frame < layer.end).map((layer) =>
    layer.kind === 'video' && <Pip key={layer.id} layer={layer} alpha={Boolean(assets.get(layer.assetId)?.alpha)} frame={frame} playing={playing} />);
}

function Pip({ layer, alpha, frame, playing }: { layer: VideoLayer; alpha: boolean; frame: number; playing: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const media = video.current;
    if (!media || !media.readyState) return;
    const position = (layer.inFrame + frame - layer.start) / FPS;
    if (!playing || Math.abs(media.currentTime - position) > .22) media.currentTime = position;
    if (!playing) media.pause();
    else if (media.paused) void media.play().catch(() => undefined);
  }, [layer, frame, playing]);
  const { x, y, scale, rotation, opacity } = layer.transform;
  const fullFrameBlend = layer.blend && layer.blend !== 'normal';
  return <video ref={video} src={assetUrl(layer.assetId, alpha && !fullFrameBlend ? 'alpha' : 'video')} muted playsInline preload="metadata" onLoadedMetadata={(event) => {
    event.currentTarget.currentTime = (layer.inFrame + frame - layer.start) / FPS;
    if (playing) void event.currentTarget.play().catch(() => undefined);
  }} style={fullFrameBlend ? {
    inset: 0, width: '100%', height: '100%', objectFit: 'cover', mixBlendMode: layer.blend, opacity, pointerEvents: 'none',
  } : {
    width: layer.fullFrame ? '100%' : '36%', height: layer.fullFrame ? '100%' : '46%', inset: 'auto', left: `${50 + x}%`, top: `${50 + y}%`, objectFit: 'contain',
    transform: `translate(-50%,-50%) rotate(${rotation}deg) scale(${scale})`, opacity, pointerEvents: 'none',
  }} />;
}
