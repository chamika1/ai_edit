'use client';

import { memo, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import {
  Clapperboard, Download, Film, FolderOpen, Maximize, Pause, Play,
  Plus, Redo2, Scissors, SkipBack, SkipForward, Trash2, Undo2, Upload, Video,
  Volume2, VolumeX, Minus, ChevronLeft, ChevronRight, X, Captions, Layers, Sparkles, Wand2, Music, Image,
  ChevronDown, LoaderCircle, MonitorPlay, SlidersHorizontal, AlertCircle,
} from 'lucide-react';
import {
  type Asset, type Clip, type Project, assetUrl, emptyProject, FPS, layout, lengthOf, makeClip,
  MAX_CLIPS, MAX_FRAMES, MAX_UPLOAD, replaceClips, splitClip, timecode, trimClip,
} from '@/lib/project';

import { AgentPanel, AudioPreview, CaptionsPanel, ClipEffects, CreatePanel, LayerInspector, ReelsPanel, VideoOverlayPreview, layerIcons, layerNames, post, waitForJob, type Proposal, type Settings } from './studio-controls';
import { clipBounds, defaultExport, defaultTransform, faceFocus, formats, layerKinds, ratioPresets, ratios, renderSize, resolutions, type ExportOptions, type FaceBox, type Layer } from '@/lib/studio';
import { mediaKind } from '@/lib/asset-types';
import { loadStudioFont } from '@/lib/studio-fonts';
import { OverlayFrame, overlayProps } from '@/lib/visuals';
import { AssetCredits } from './asset-credits';
import { browserLoad, browserSave } from '@/lib/storage';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TooltipProvider } from '@/components/ui/tooltip';
import { applyTemplate, type TemplateId } from '@/lib/templates';
import { ProjectName, TimeJump, ToolButton, WorkspaceMode } from './editor-controls';
import { TimelineRuler, TimelineTracks, type TrackTrim, type TrimTarget } from './timeline-view';

declare global {
  interface Window {
    desktopEditor?: {
      chooseMedia: () => Promise<{ id?: string; error?: string }>;
      importDroppedFile: (file: File) => Promise<{ id?: string; error?: string }>;
      settings: () => Promise<void>;
      exportFolder: () => Promise<string>;
      chooseExportFolder: () => Promise<string | null>;
      chooseExportFile: (format: ExportOptions['format']) => Promise<string | null>;
      writeExport: (selection: string, download: string) => Promise<string>;
      loadProject: () => Promise<string | null>;
      saveProject: (json: string) => Promise<void>;
    };
  }
}

const key = 'ai-edit-project-v1';
const editorTabs = [
  { value: 'clip', label: 'Inspector', short: 'Clip', icon: Layers },
  { value: 'captions', label: 'Captions', short: 'Captions', icon: Captions },
  { value: 'create', label: 'Create', short: 'Create', icon: Wand2 },
  { value: 'agent', label: 'Agent', short: 'Agent', icon: Sparkles },
  { value: 'reels', label: 'Smart Reels', short: 'Reels', icon: Film },
] as const;
type EditorTab = typeof editorTabs[number]['value'];
type History = { past: Project[]; current: Project; future: Project[] };

const EditorTabsList = memo(function EditorTabsList() {
  return <TabsList className="studio-tabs" aria-label="Editing panels" transition={{ type: 'spring', stiffness: 480, damping: 39 }}>
    {editorTabs.map(({ value, label, short, icon: Icon }) =>
      <TabsTrigger key={value} value={value} aria-label={label} className="studio-tab">
        <Icon size={16} /><span>{short}</span>
      </TabsTrigger>,
    )}
  </TabsList>;
});

function useProject() {
  const [history, setHistory] = useState<History>({ past: [], current: emptyProject, future: [] });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let disposed = false;
    async function restore() {
      try {
        const stored = window.desktopEditor ? await window.desktopEditor.loadProject() : await browserLoad(key).catch(() => null);
        const raw = stored ?? localStorage.getItem(key);
        if (raw && !disposed) {
          const current: Project = JSON.parse(raw);
          if (current.version === 1 && Array.isArray(current.assets) && current.tracks?.[0]?.type === 'video'
            && Array.isArray(current.tracks[0].clips)) setHistory({ past: [], current, future: [] });
        }
      } catch { /* Unavailable or invalid storage still opens a fresh workspace. */ }
      if (!disposed) setReady(true);
    }
    void restore();
    return () => { disposed = true; };
  }, []);
  useEffect(() => {
    if (!ready) return;
    const value = JSON.stringify(history.current);
    const persist = window.desktopEditor ? window.desktopEditor.saveProject(value) : browserSave(key, value);
    void persist.catch(() => {
      try { localStorage.setItem(key, value); } catch { /* Storage may be disabled. */ }
    });
  }, [ready, history.current]);

  const edit = (apply: (project: Project) => Project) => setHistory(({ past, current, future }) => {
    const updated = apply(current);
    return updated === current ? { past, current, future } :
      { past: [...past.slice(-49), current], current: updated, future: [] };
  });
  const undo = () => setHistory((state) => {
    const previous = state.past.at(-1);
    return previous ? { past: state.past.slice(0, -1), current: previous, future: [state.current, ...state.future] } : state;
  });
  const redo = () => setHistory((state) => {
    const next = state.future[0];
    return next ? { past: [...state.past, state.current], current: next, future: state.future.slice(1) } : state;
  });
  return { ...history, edit, undo, redo, ready };
}

export default function Editor() {
  const history = useProject();
  const [draft, setDraft] = useState<Proposal>();
  const project = draft?.changed ? draft.project : history.current;
  const [tab, setTab] = useState<EditorTab>('clip');
  const [layerId, setLayerId] = useState('');
  const [cueSelection, setCueSelection] = useState<{ assetId: string; id: string }>();
  const [trimPreview, setTrimPreview] = useState<TrackTrim>();
  const trimDrag = useRef<{ pointer: number; clientX: number; scale: number; target: TrimTarget } | null>(null);
  const [providers, setProviders] = useState<Settings>({ claude: false, gemini: false, references: false, googleStt: false, deepseek: false });
  const [exportOptions, setExportOptions] = useState<ExportOptions>(defaultExport);
  const [exportFolder, setExportFolder] = useState('');
  const [saveStatus, setSaveStatus] = useState('');
  const [rendered, setRendered] = useState('');
  const [desktop, setDesktop] = useState(false);
  const overlay = useMemo(() => overlayProps(project), [project]);
  const fonts = useMemo(() => project.assets.filter((asset) => asset.kind === 'font'), [project.assets]);
  useEffect(() => { for (const font of fonts) void loadStudioFont(font.id, assetUrl(font.id, 'media')); }, [fonts]);
  const cueMarkers = useMemo(() => {
    const stride = Math.max(1, Math.ceil(overlay.cues.length / 700));
    return overlay.cues.filter((_, index) => index % stride === 0);
  }, [overlay.cues]);
  useEffect(() => {
    const editor = window.desktopEditor;
    setDesktop(Boolean(editor));
    if (editor) void editor.exportFolder().then(setExportFolder).catch(() => undefined);
    const refresh = () => { void fetch('/api/settings', { cache: 'no-store' }).then((response) => response.json()).then(setProviders).catch(() => undefined); };
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  useEffect(() => {
    if (!saveStatus) return;
    const timer = setTimeout(() => setSaveStatus(''), 6000);
    return () => clearTimeout(timer);
  }, [saveStatus]);
  const timeline = useMemo(() => layout(project), [project]);
  const total = timeline.at(-1)?.end ?? 0;
  const selectedLayer = project.layers?.find((layer) => layer.id === layerId);
  const assets = useMemo(() => new Map(project.assets.map((asset) => [asset.id, asset])), [project]);
  const [selectedId, setSelectedId] = useState('');
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [zoom, setZoom] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const timelineScroll = useRef<HTMLDivElement>(null);
  const seekFrame = useRef(0);
  const resumeAfterScrub = useRef(false);
  const operation = useRef(false);
  const frame = Math.min(position, total);
  const active = timeline.find((entry) => entry.start <= frame && frame < entry.end) ?? timeline.at(-1);
  const selected = timeline.find((entry) => entry.clip.id === selectedId) ?? active;
  const selectedAsset = selected && assets.get(selected.clip.assetId);
  const activeAsset = active && assets.get(active.clip.assetId);
  const currentSource = active ? active.clip.inFrame + Math.min(frame, active.end - 1) - active.start : 0;
  const sourceAtMount = useRef(currentSource);
  const rulerFrames = useMemo(() => FPS * Math.max(12, Math.ceil(total / FPS),
    ...((project.layers ?? []).map((layer) => Math.ceil(layer.end / FPS)))), [total, project.layers]);

  function seek(value: number, reveal = true) {
    const next = Math.max(0, Math.min(total, Math.round(value)));
    const entry = timeline.find((candidate) => candidate.start <= next && next < candidate.end) ?? timeline.at(-1);
    seekFrame.current = next;
    setPosition(next);
    const scroll = timelineScroll.current;
    if (reveal && scroll && zoom > 0) {
      const pixel = next / rulerFrames * (scroll.firstElementChild?.clientWidth ?? scroll.scrollWidth);
      if (pixel < scroll.scrollLeft || pixel > scroll.scrollLeft + scroll.clientWidth) {
        scroll.scrollLeft = Math.max(0, pixel - scroll.clientWidth * .3);
      }
    }
    if (entry) {
      sourceAtMount.current = entry.clip.inFrame + Math.min(next, entry.end - 1) - entry.start;
      if (entry.clip.id === active?.clip.id && video.current?.readyState) {
        const time = sourceAtMount.current / FPS;
        if (Math.abs(video.current.currentTime - time) >= .5 / FPS) video.current.currentTime = time;
      }
    }
  }

  function stopEdit() {
    video.current?.pause();
    setPlaying(false);
    setError('');
  }

  function onReady(element: HTMLVideoElement) {
    element.currentTime = sourceAtMount.current / FPS;
    if (playing) void play(element);
  }

  async function play(element: HTMLVideoElement) {
    try { await element.play(); }
    catch (error) {
      if (video.current !== element || (error instanceof DOMException && error.name === 'AbortError')) return;
      setPlaying(false);
      setError('Could not start playback.');
    }
  }

  function scrub(active: boolean) {
    if (active) {
      resumeAfterScrub.current = playing;
      video.current?.pause();
      setPlaying(false);
    } else if (resumeAfterScrub.current) {
      resumeAfterScrub.current = false;
      if (seekFrame.current < total) setPlaying(true);
    }
  }

  useEffect(() => {
    if (!playing || !active) return;
    const mounted = video.current;
    if (mounted?.readyState && mounted.paused) void play(mounted);
    let request = 0;
    const update = () => {
      const element = video.current;
      if (element && !element.seeking && element.readyState >= 2) {
        const sourceFrame = Math.floor(element.currentTime * FPS + 0.001);
        if (sourceFrame >= active.clip.outFrame || element.ended) {
          const next = timeline.find((entry) => entry.start === active.end);
          const continuous = !element.ended && next?.clip.assetId === active.clip.assetId && next.clip.inFrame === active.clip.outFrame;
          if (!continuous) element.pause();
          seekFrame.current = active.end;
          setPosition(active.end);
          if (active.end >= total) {
            element.currentTime = (active.clip.outFrame - 1) / FPS;
            setPlaying(false);
          }
          return;
        }
        const next = Math.max(active.start, active.start + sourceFrame - active.clip.inFrame);
        if (next !== seekFrame.current) {
          seekFrame.current = next;
          setPosition(next);
        }
      }
      request = requestAnimationFrame(update);
    };
    request = requestAnimationFrame(update);
    return () => cancelAnimationFrame(request);
  }, [active, playing, timeline, total]);

  function togglePlayback() {
    if (!video.current || !active) return;
    if (playing) {
      video.current.pause();
      setPlaying(false);
      return;
    }
    if (frame >= total) seek(0);
    setPlaying(true);
  }

  function editProject(next: Project) {
    if (draft?.changed) return;
    stopEdit();
    history.edit(() => next);
  }

  async function runJob<T>(label: string, work: () => Promise<T>): Promise<T | undefined> {
    if (operation.current) return;
    operation.current = true;
    stopEdit();
    setBusy(label);
    try { return await work(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The operation failed.'); }
    finally { operation.current = false; setBusy(null); }
  }

  function add(asset: Asset, imported = false) {
    if (asset.kind === 'font' || asset.kind === 'lut') {
      if (imported) editProject({ ...project, assets: [...project.assets, asset] });
      else if (asset.kind === 'font') { editProject({ ...project, captionFontId: asset.id }); setTab('captions'); }
      else if (selected) { changeClip({ lutId: asset.id }); setTab('clip'); setLayerId(''); }
      return;
    }
    if (asset.kind === 'image' || asset.kind === 'audio') {
      const updated = imported ? { ...project, assets: [...project.assets, asset] } : project;
      if (!total || (project.layers?.length ?? 0) >= 50) {
        if (imported) editProject(updated);
        setError(!total ? 'Add a video first, then place this asset on the timeline.' : 'The project has 50 overlay and audio layers.');
        return;
      }
      const start = Math.min(frame, total - 1);
      const base = { id: crypto.randomUUID(), start, end: Math.min(total, start + (asset.kind === 'audio' ? asset.frames : FPS * 5)), assetId: asset.id };
      const layer: Layer = asset.kind === 'audio'
        ? { ...base, kind: 'audio', inFrame: 0, volume: 1 }
        : { ...base, kind: 'image', transform: { ...defaultTransform } };
      editProject({ ...updated, layers: [...(updated.layers ?? []), layer] });
      setLayerId(layer.id);
      setTab('clip');
      return;
    }
    const hasRoom = timeline.length < MAX_CLIPS && total + asset.frames <= MAX_FRAMES;
    if (!hasRoom && !imported) {
      setError('The timeline supports up to 50 video clips.');
      return;
    }
    const clip = makeClip(asset);
    stopEdit();
    history.edit((current) => {
      const updated = imported ? { ...current, assets: [...current.assets, asset] } : current;
      return hasRoom ? replaceClips(updated, [...updated.tracks[0].clips, clip]) : updated;
    });
    if (hasRoom) {
      setSelectedId(clip.id);
      setPosition(total);
      seekFrame.current = total;
    } else {
      setError('Video imported. Shorten the timeline to add it.');
    }
  }

  async function importVideo(file?: File) {
    if (!file || !history.ready || draft?.changed) return;
    if (window.desktopEditor && file.size > MAX_UPLOAD) {
      const asset = await runJob('Preparing local media…', async () => {
        const result = await window.desktopEditor!.importDroppedFile(file);
        if (result.error) throw new Error(result.error);
        if (result.id) return (await waitForJob<Asset>(result.id)).result;
      });
      if (asset) add(asset, true);
      return;
    }
    if (file.size > MAX_UPLOAD) { setError('Use the desktop importer for files over 200 MB.'); return; }
    const asset = await runJob('Preparing media…', async () => {
      const kind = mediaKind(file.name, file.type);
      const response = await fetch('/api/assets', {
        method: 'POST', headers: { 'x-file-name': encodeURIComponent(file.name), 'x-media-kind': kind }, body: file,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      return data as Asset;
    });
    if (asset) add(asset, true);
  }

  async function chooseMedia() {
    if (!window.desktopEditor) { input.current?.click(); return; }
    const asset = await runJob('Preparing local media…', async () => {
      const result = await window.desktopEditor?.chooseMedia();
      if (result?.error) throw new Error(result.error);
      if (result?.id) return (await waitForJob<Asset>(result.id)).result;
    });
    if (asset) add(asset, true);
  }

  async function exportVideo(asPreview = false) {
    if (!total) return;
    const editor = asPreview ? undefined : window.desktopEditor;
    setSaveStatus('');
    const url = await runJob(asPreview ? 'Rendering preview…' : editor ? 'Choose where to save…' : 'Rendering export…', async () => {
      const options = asPreview ? defaultExport : exportOptions;
      const destination = editor ? await editor.chooseExportFile(options.format) : null;
      if (editor && !destination) return;
      if (editor) setBusy('Rendering export…');
      const { id } = await post<{ id: string }>('export', { project, ...options, queued: true });
      const { download } = await waitForJob(id);
      if (!download) throw new Error('The rendered video is unavailable.');
      if (editor && destination) {
        setBusy('Saving export…');
        setExportFolder(await editor.writeExport(destination, download));
        setSaveStatus('Export saved');
        return;
      }
      return download;
    });
    if (!url) return;
    if (asPreview) setRendered(`${url}?preview=1`);
    else {
      const link = document.createElement('a');
      link.href = url;
      link.download = '';
      link.click();
    }
  }

  async function chooseExportFolder() {
    const folder = await runJob('Choose the export folder…', async () => window.desktopEditor?.chooseExportFolder());
    if (folder) setExportFolder(folder);
  }

  function changeLayer(next: Layer) {
    editProject({ ...project, layers: (project.layers ?? []).map((layer) => layer.id === next.id ? next : layer) });
  }

  function addBroll(asset: Asset) {
    if (!total || (project.layers?.length ?? 0) >= 50) { setError('Add a main timeline clip before placing B-roll.'); return; }
    const start = Math.min(frame, total - 1);
    const layer: Layer = { kind: 'video', id: crypto.randomUUID(), start, end: Math.min(total, start + asset.frames, start + 5 * FPS),
      assetId: asset.id, inFrame: 0, fullFrame: asset.alpha || undefined, transform: asset.alpha ? { ...defaultTransform } : { ...defaultTransform, x: 24, y: -17 } };
    editProject({ ...project, layers: [...(project.layers ?? []), layer] });
    setLayerId(layer.id);
    setTab('clip');
  }

  function removeLayer() {
    editProject({ ...project, layers: (project.layers ?? []).filter((layer) => layer.id !== layerId) });
    setLayerId('');
  }

  function addLayer(kind: 'text' | 'adjustment', footer = false) {
    if (!total || (project.layers?.length ?? 0) >= 50) {
      setError(!total ? 'Import footage before adding layers.' : 'The project already has 50 overlay and audio layers.');
      return;
    }
    const start = Math.min(frame, total - 1);
    const base = { id: crypto.randomUUID(), start, end: Math.min(total, start + FPS * 4) };
    const layer: Layer = kind === 'text'
      ? { ...base, kind, text: footer ? 'Name / title' : 'Your title', color: '#ffffff', animation: 'rise',
        transform: { ...defaultTransform, y: footer ? 25 : 0, scale: footer ? .7 : 1 } }
      : { ...base, kind, look: 'cinematic' };
    editProject({ ...project, layers: [...(project.layers ?? []), layer] });
    setLayerId(layer.id);
    setTab('clip');
  }

  function chooseTemplate(id: TemplateId) {
    const next = applyTemplate(project, id, frame, crypto.randomUUID());
    if (next === project) { setError('Add a video and leave room for a title before using this template.'); return; }
    editProject(next);
    if ((next.layers?.length ?? 0) > (project.layers?.length ?? 0)) {
      setLayerId(next.layers!.at(-1)!.id);
      setTab('clip');
    }
  }

  function changeClip(options: NonNullable<Clip['options']>) {
    if (!selected) return;
    editProject(replaceClips(project, project.tracks[0].clips.map((clip) => clip.id === selected.clip.id
      ? { ...clip, options: { ...clip.options, ...options } } : clip)));
  }

  async function trackFaces() {
    if (!selected) return;
    const { clip } = selected;
    const result = await runJob('Tracking faces…', () => post<{ faces: FaceBox[] }>('analysis', {
      kind: 'faces', assetId: clip.assetId, start: clip.inFrame, end: clip.outFrame, consent: true,
    }));
    if (result) changeClip({ faces: result.faces, blurIds: undefined, subject: undefined });
  }

  async function beatCuts(audioLayer?: Extract<Layer, { kind: 'audio' }>) {
    if (!selected) return;
    const result = await runJob('Finding audio beats…', () => post<{ beats: number[] }>('analysis', {
      kind: 'beats', assetId: audioLayer?.assetId ?? selected.clip.assetId,
    }));
    if (!result) return;
    let next = project;
    let last = -FPS;
    for (const beat of result.beats) {
      const point = audioLayer ? audioLayer.start + beat - audioLayer.inFrame : selected.start + beat - selected.clip.inFrame;
      if (point - last < 12 || (audioLayer && (point < audioLayer.start || point >= audioLayer.end))) continue;
      const entry = layout(next).find((clip) => point > clip.start + 2 && point < clip.end - 2);
      if (!entry || (!audioLayer && (point <= selected.start || point >= selected.end))) continue;
      next = splitClip(next, entry.clip.id, point, crypto.randomUUID());
      last = point;
    }
    if (next === project) setError('No usable beats were found in this range.');
    else setDraft({ project: next, changed: true, summary: 'Beat cuts are ready. Review the draft before accepting.' });
  }

  function propose(proposal: Proposal) {
    stopEdit();
    setDraft(proposal);
    setSelectedId('');
    setLayerId('');
    setPosition(0);
    seekFrame.current = 0;
  }

  function settleDraft(accept: boolean) {
    stopEdit();
    if (accept && draft?.changed) history.edit(() => draft.project);
    setDraft(undefined);
    setRendered('');
    setSelectedId('');
    setLayerId('');
    setPosition(0);
  }

  function moveTimelineClip(sourceId: string, targetId: string) {
    if (draft?.changed || busy || sourceId === targetId) return;
    const clips = [...project.tracks[0].clips];
    const from = clips.findIndex((clip) => clip.id === sourceId);
    const to = clips.findIndex((clip) => clip.id === targetId);
    if (from < 0 || to < 0) return;
    clips.splice(to, 0, ...clips.splice(from, 1));
    const next = replaceClips(project, clips);
    editProject(next);
    setSelectedId(sourceId);
    setPosition(layout(next)[to].start);
  }

  function moveLayer(id: string, point: number) {
    if (busy || draft?.changed) return;
    const layer = project.layers?.find((item) => item.id === id);
    if (!layer) return;
    const snap = [frame, ...timeline.map((entry) => entry.start), total].find((mark) => Math.abs(mark - point) <= 4);
    const start = clipBounds(snap ?? point, 0, Math.max(0, total - 1));
    const delta = start - layer.start;
    const moved = { ...layer, start, end: layer.end + delta };
    if (moved.kind === 'text' || moved.kind === 'image') moved.keys = moved.keys?.map((key) => ({ ...key, frame: key.frame + delta }));
    changeLayer(moved);
  }

  function trimTimeline(target: TrimTarget, delta: number, commit: boolean) {
    if (disabled) return;
    const entry = target.kind === 'clip' ? timeline.find(({ clip }) => clip.id === target.id) : undefined;
    if (entry) {
      const { clip, start } = entry;
      const asset = assets.get(clip.assetId);
      if (!asset) return;
      const limit = Math.min(asset.frames, clip.inFrame + MAX_FRAMES - total + lengthOf(clip));
      const first = target.edge === 'start'
        ? clipBounds(clip.inFrame + delta, Math.max(0, clip.outFrame - MAX_FRAMES + total - lengthOf(clip)), clip.outFrame - 1)
        : clip.inFrame;
      const last = target.edge === 'end' ? clipBounds(clip.outFrame + delta, first + 1, limit) : clip.outFrame;
      if (commit) {
        const next = trimClip(project, clip.id, first, last);
        if (next !== project) {
          editProject(next);
          setPosition(target.edge === 'start' ? start : start + last - first - 1);
        }
      } else {
        setTrimPreview({ ...target, start: start + first - clip.inFrame, end: start + last - clip.inFrame });
        seek(clipBounds(start + (target.edge === 'start' ? first : last - 1) - clip.inFrame, start, entry.end - 1), false);
      }
      return;
    }

    const layer = project.layers?.find((item) => item.id === target.id);
    if (!layer || target.kind !== 'layer') return;
    const media = layer.kind === 'video' || layer.kind === 'audio' ? layer : undefined;
    const maximum = media ? Math.min(MAX_FRAMES, layer.start + (assets.get(media.assetId)?.frames ?? 0) - media.inFrame) : MAX_FRAMES;
    const start = target.edge === 'start'
      ? clipBounds(layer.start + delta, media ? Math.max(0, layer.start - media.inFrame) : 0, layer.end - 1)
      : layer.start;
    const end = target.edge === 'end' ? clipBounds(layer.end + delta, start + 1, maximum) : layer.end;
    if (!commit) {
      setTrimPreview({ ...target, start, end });
      seek(target.edge === 'start' ? start : end - 1, false);
      return;
    }
    if (start === layer.start && end === layer.end) return;
    const updated = { ...layer, start, end };
    if (updated.kind === 'video' || updated.kind === 'audio') updated.inFrame += start - layer.start;
    if (updated.kind === 'text' || updated.kind === 'image') updated.keys = updated.keys?.filter((key) => start <= key.frame && key.frame < end);
    changeLayer(updated);
    setPosition(Math.min(total, target.edge === 'start' ? start : end - 1));
  }

  function trimTarget(element: Element | null): TrimTarget | undefined {
    const grip = element?.closest<HTMLElement>('[data-trim]');
    const edge = grip?.dataset.trim;
    const id = grip?.dataset.trimId;
    if (!id || (edge !== 'start' && edge !== 'end')) return;
    return { id, edge, kind: grip.dataset.trimKind === 'layer' ? 'layer' : 'clip' };
  }

  function startTimelinePointer(event: PointerEvent<HTMLDivElement>) {
    const element = event.target;
    if (!(element instanceof HTMLElement) || event.button !== 0 || !total) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const target = trimTarget(element);
    if (target && !disabled && event.isPrimary && !trimDrag.current) {
      event.preventDefault();
      stopEdit();
      trimDrag.current = { pointer: event.pointerId, clientX: event.clientX, scale: rulerFrames / bounds.width, target };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (element.classList.contains('lane')) seek((event.clientX - bounds.left) / bounds.width * rulerFrames);
  }

  function finishTimelineTrim(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    const drag = trimDrag.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    trimDrag.current = null;
    setTrimPreview(undefined);
    if (commit) trimTimeline(drag.target, Math.round((event.clientX - drag.clientX) * drag.scale), true);
  }

  function split() {
    if (!active || draft?.changed) return;
    const rightId = crypto.randomUUID();
    const next = splitClip(project, active.clip.id, frame, rightId);
    if (next === project) return;
    stopEdit();
    history.edit(() => next);
    setSelectedId(rightId);
  }

  function remove() {
    if (draft?.changed) return;
    if (selectedLayer) { removeLayer(); return; }
    if (!selected) return;
    stopEdit();
    const clips = project.tracks[0].clips.filter((clip) => clip.id !== selected.clip.id);
    history.edit((current) => replaceClips(current, clips));
    setSelectedId('');
    setPosition(Math.min(selected.start, total - lengthOf(selected.clip)));
  }

  function move(offset: number) {
    if (!selected) return;
    const clips = [...project.tracks[0].clips];
    const index = clips.findIndex((clip) => clip.id === selected.clip.id);
    const next = index + offset;
    if (next < 0 || next >= clips.length) return;
    [clips[index], clips[next]] = [clips[next], clips[index]];
    stopEdit();
    const updated = replaceClips(project, clips);
    history.edit(() => updated);
    setPosition(layout(updated)[next].start);
  }

  function trim(inFrame: number, outFrame: number) {
    if (!selected) return 'Choose a clip first.';
    const next = trimClip(project, selected.clip.id, inFrame, outFrame);
    if (next === project) {
      if (inFrame === selected.clip.inFrame && outFrame === selected.clip.outFrame) return '';
      return 'Use an in point before the out point, within the source duration.';
    }
    if ((layout(next).at(-1)?.end ?? 0) > MAX_FRAMES) return 'The timeline is too long.';
    stopEdit();
    history.edit(() => next);
    setPosition(selected.start);
    return '';
  }

  function undo() { stopEdit(); history.undo(); }
  function redo() { stopEdit(); history.redo(); }

  const editorShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (rendered || busy || (event.target instanceof HTMLElement && /INPUT|TEXTAREA|BUTTON|SELECT/.test(event.target.tagName))) return;
    if (event.code === 'Space') { event.preventDefault(); togglePlayback(); }
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (!draft?.changed) { if (event.shiftKey) redo(); else undo(); }
    } else if (event.key.toLowerCase() === 's' && !event.ctrlKey && !event.metaKey) split();
    else if (event.key === 'Delete') remove();
    else if (event.key === 'ArrowLeft') { event.preventDefault(); seek(frame - 1); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); seek(frame + 1); }
  });
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => editorShortcut(event);
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  const activeKey = active ? `${active.clip.id}-${active.clip.inFrame}-${active.clip.outFrame}-${active.start}` : '';
  const lastKey = useRef('');
  if (activeKey !== lastKey.current) {
    sourceAtMount.current = currentSource;
    lastKey.current = activeKey;
  }
  useLayoutEffect(() => {
    const element = video.current;
    if (!element?.readyState) return;
    const time = sourceAtMount.current / FPS;
    if (element.paused || Math.abs(element.currentTime - time) > 2 / FPS) element.currentTime = time;
  }, [activeKey]);

  const selectedIndex = timeline.findIndex((entry) => entry.clip.id === selected?.clip.id);
  const disabled = Boolean(busy || draft?.changed);
  const aspect = project.ratio ?? '16:9';
  const canvasRatio = ratioPresets[aspect].width / ratioPresets[aspect].height;
  const [exportWidth, exportHeight] = renderSize(aspect, exportOptions.resolution, exportOptions.format);
  const effect = (project.layers ?? []).findLast((layer) => layer.kind === 'adjustment' && layer.start <= frame && frame < layer.end);
  const look = effect?.kind === 'adjustment' ? effect.look : active?.clip.options?.look;
  const pictureFilter = look === 'mono' ? 'grayscale(1)' : look === 'warm' ? 'sepia(.26)' : look === 'vivid' ? 'saturate(1.38) contrast(1.08)' :
    look === 'cinematic' ? 'saturate(.77) contrast(1.12) brightness(.93)' : undefined;
  const reframe = active?.clip.options?.reframe && aspect !== '16:9';
  const face = reframe ? active?.clip.options?.faces?.findLast((face) => face.id === (active?.clip.options?.subject ?? active?.clip.options?.faces?.[0]?.id) && face.frame <= currentSource) : undefined;
  const sourceRatio = activeAsset?.width && activeAsset.height ? activeAsset.width / activeAsset.height : 16 / 9;
  const facePoint = face ? faceFocus(face, sourceRatio) : undefined;
  const centerCrop = (focus: number, scale: number) => scale > 1 ? clipBounds((focus * scale - .5) / (scale - 1), 0, 1) * 100 : 50;
  const objectPosition = facePoint ? `${centerCrop(facePoint.x, sourceRatio / canvasRatio)}% ${centerCrop(facePoint.y, canvasRatio / sourceRatio)}%` : 'center';
  useEffect(() => { if (video.current) video.current.volume = clipBounds(active?.clip.options?.volume ?? 1, 0, 1); }, [active]);
  const canSplit = !!active && frame > active.start && frame < active.end && timeline.length < MAX_CLIPS;

  return (
    <MotionConfig reducedMotion="user"><TooltipProvider delayDuration={350}>
    <div className="studio" data-multi={total > 0} onDragOver={(event) => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      if (!busy) setDragging(true);
    }} onDrop={(event) => { event.preventDefault(); setDragging(false); void importVideo(event.dataTransfer.files[0]); }}>
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand"><span className="brand-mark"><Clapperboard size={21} strokeWidth={2.2} /></span>
            <span>AI Edit<span className="brand-studio"> Studio</span></span></div>
          <div className="project-divider" />
          <ProjectName name={project.name} ready={history.ready} disabled={disabled} save={(name) => editProject({ ...project, name })} />
        </div>
        <WorkspaceMode desktop={desktop} ready={history.ready} />
        <div className="top-actions">
          <div className="history-actions" aria-label="History">
            <ToolButton label="Undo" onClick={undo} disabled={!history.past.length || disabled}><Undo2 size={17} /></ToolButton>
            <ToolButton label="Redo" onClick={redo} disabled={!history.future.length || disabled}><Redo2 size={17} /></ToolButton>
          </div>
          {desktop && <ToolButton label="Provider settings" onClick={() => void window.desktopEditor?.settings()}><SlidersHorizontal size={16} /></ToolButton>}
          <div className="export-controls">
            <Button className="primary export-action" disabled={!total || disabled} onClick={() => void exportVideo()}>
              {busy?.startsWith('Rendering export') ? <LoaderCircle className="working-spinner" size={16} /> : <Download size={16} />}
              Export {exportOptions.format === 'transparent' ? 'graphics' : exportOptions.format.toUpperCase()}
            </Button>
            <Popover>
              <PopoverTrigger asChild><Button className="primary export-toggle" aria-label="Export settings"><ChevronDown size={15} /></Button></PopoverTrigger>
              <PopoverContent sideOffset={10} align="end" className="export-menu studio-form" aria-label="Export settings">
                <strong>Export settings</strong>
                <label>Format<select value={exportOptions.format} onChange={(event) => setExportOptions({ ...exportOptions, format: event.target.value as ExportOptions['format'] })}>
                  {formats.map((format) => <option key={format} value={format}>{format === 'transparent' ? 'Transparent graphics (WebM)' : format.toUpperCase()}</option>)}
                </select></label>
                <label>Aspect ratio<select aria-label="Export aspect ratio" value={aspect} disabled={disabled} onChange={(event) => editProject({ ...project, ratio: event.target.value as Project['ratio'] })}>
                  {ratios.map((ratio) => <option key={ratio} value={ratio}>{ratioPresets[ratio].label} · {ratio}</option>)}
                </select></label>
                <label>Resolution<select aria-label="Resolution" disabled={exportOptions.format === 'gif'} value={exportOptions.resolution} onChange={(event) => setExportOptions({ ...exportOptions, resolution: Number(event.target.value) as ExportOptions['resolution'] })}>
                  {resolutions.map((resolution) => <option key={resolution} value={resolution}>{renderSize(aspect, resolution, exportOptions.format).join(' × ')}</option>)}
                </select></label>
                <label>Framing<select aria-label="Canvas framing" value={project.frameFit ?? 'fit'} disabled={disabled} onChange={(event) =>
                  editProject({ ...project, frameFit: event.target.value as Project['frameFit'] })}>
                  <option value="fit">Fit · keep the full image</option>
                  <option value="fill">Fill · crop to the frame</option>
                </select></label>
                {desktop && <div className="export-folder">
                  <span>Default save folder</span>
                  <small title={exportFolder}>{exportFolder || 'Downloads'}</small>
                  <Button type="button" variant="outline" className="secondary" disabled={!!busy} onClick={() => void chooseExportFolder()}>Change folder</Button>
                </div>}
                <AssetCredits project={project} />
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </header>

      <main className="workspace">
        <aside className="media panel" aria-label="Media library">
          <div className="panel-title"><span><FolderOpen size={18} /> Media</span><span className="asset-count" aria-label={`${project.assets.length} media assets`}>{project.assets.length}</span></div>
          <div className="media-content">
            <Button variant="ghost" className="upload" onClick={() => void chooseMedia()} disabled={disabled || !history.ready}>
              <span className="upload-icon"><Upload size={20} /></span>
              <strong>Import media</strong>
              <small>Drop video, audio, images, LUTs, or fonts</small>
            </Button>
            <input ref={input} type="file" accept="video/*,audio/*,image/*,.mkv,.mov,.webm,.cube,.3dl,.ttf,.otf" hidden onChange={(event) => {
              void importVideo(event.target.files?.[0]);
              event.target.value = '';
            }} />
            <div className="asset-list">
              {project.assets.map((asset) => <div className="asset" key={asset.id}>
                <div className="asset-thumb" style={{ backgroundImage: asset.kind === 'image' || asset.kind === 'video' || !asset.kind ? `url("${assetUrl(asset.id, asset.kind === 'image' ? 'media' : 'poster')}")` : undefined }}>{asset.kind === 'audio' ? <Music size={15} /> : asset.kind === 'image' ? <Image size={15} /> : asset.kind === 'font' ? <Captions size={15} /> : asset.kind === 'lut' ? <SlidersHorizontal size={15} /> : <Film size={15} />}</div>
                <div className="asset-info"><strong title={asset.name}>{asset.name}</strong><small>{asset.kind === 'lut' ? `${asset.extension?.toUpperCase()} LUT` : asset.kind === 'font' ? asset.fontFamily : timecode(asset.frames)}</small></div>
                {(!asset.kind || asset.kind === 'video') && <button className="icon small-asset-action" aria-label={`Overlay ${asset.name} as B-roll`}
                  title="Add as B-roll overlay" disabled={!total || disabled} onClick={() => addBroll(asset)}><Layers size={15} /></button>}
                <button className="icon small-asset-action" aria-label={asset.kind === 'font' ? `Apply ${asset.name} to captions` : asset.kind === 'lut' ? `Apply ${asset.name} to clip` : `Add ${asset.name} to timeline`}
                  title={asset.kind === 'font' || asset.kind === 'lut' ? 'Apply to project' : 'Add to timeline'}
                  onClick={() => add(asset)} disabled={disabled || (asset.kind === 'lut' && !selected)}><Plus size={17} /></button>
              </div>)}
            </div>
          </div>
        </aside>

        <section className="preview panel" aria-label="Preview">
          <div className="panel-title"><span><MonitorPlay size={17} /> {draft?.changed ? 'Draft preview' : 'Preview'}</span>
            <div className="preview-actions"><ToolButton label="Render preview" disabled={!!busy || !total} onClick={() => void exportVideo(true)}><Film size={16} /></ToolButton>
              <select aria-label="Aspect ratio" value={aspect} disabled={disabled} onChange={(event) => editProject({ ...project, ratio: event.target.value as Project['ratio'] })}>
                {ratios.map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}</select></div>
          </div>
          <div className="stage" ref={stage}>
            <div className="canvas" data-aspect={aspect} style={{ '--canvas-ratio': canvasRatio } as CSSProperties}>
              {active && activeAsset ? <video key={activeAsset.id} ref={video} src={assetUrl(activeAsset.id)} playsInline muted={muted}
                style={{ filter: pictureFilter, objectFit: reframe || project.frameFit === 'fill' ? 'cover' : 'contain', objectPosition }}
                preload="auto" onLoadedMetadata={(event) => onReady(event.currentTarget)}
                onError={() => { setPlaying(false); setError('This media is no longer available. Import it again to continue.'); }}
              /> : <div className="empty-preview"><span><Video size={30} strokeWidth={1.5} /></span><strong>Start with a video</strong><p>Import footage to play and edit it here.</p><Button variant="outline" className="secondary" onClick={() => void chooseMedia()} disabled={disabled || !history.ready}><Plus size={16} /> Import video</Button></div>}
              {active && <VideoOverlayPreview project={project} assets={assets} frame={frame} playing={playing && !rendered} />}
              {active && <OverlayFrame {...overlay} frame={Math.min(frame, Math.max(0, total - 1))} />}
            </div>
          </div>
          <AudioPreview project={project} frame={frame} playing={playing && !rendered} muted={muted} />
          <div className="transport">
            <div className="clock"><TimeJump frame={frame} disabled={!total} seek={seek} /><span> / {timecode(total)}</span></div>
            <div className="transport-buttons">
              <ToolButton label="Go to start" disabled={!total} onClick={() => seek(0)}><SkipBack size={17} /></ToolButton>
              <ToolButton className="play" label={playing ? 'Pause' : 'Play'} disabled={!total} onClick={togglePlayback}>{playing ? <Pause size={18} /> : <Play size={18} />}</ToolButton>
              <ToolButton label="Go to end" disabled={!total} onClick={() => seek(total)}><SkipForward size={17} /></ToolButton>
            </div>
            <div className="view-buttons">
              <button className="icon" aria-label={muted ? 'Unmute' : 'Mute'} disabled={!total} onClick={() => setMuted(!muted)}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
              <button className="icon" aria-label="Full screen" disabled={!total} onClick={() => { void stage.current?.requestFullscreen().catch(() => setError('Full screen is unavailable.')); }}><Maximize size={17} /></button>
            </div>
          </div>
        </section>

        <aside className="inspector panel" aria-label="Clip inspector">
          <Tabs value={tab} onValueChange={(value) => setTab(value as EditorTab)} className="inspector-tabs">
            <EditorTabsList />
            <TabsContent value="clip" className="inspector-scroll">
              {selectedLayer ? <LayerInspector key={selectedLayer.id} layer={selectedLayer}
              asset={'assetId' in selectedLayer ? assets.get(selectedLayer.assetId) : undefined} frame={frame} disabled={disabled}
              assets={project.assets} change={changeLayer} remove={removeLayer} onBeats={selectedLayer.kind === 'audio' ? () => void beatCuts(selectedLayer) : undefined} />
              : selected && selectedAsset ? <div className="inspector-body">
                <div className="clip-name"><Film size={17} /><strong title={selectedAsset.name}>{selectedAsset.name}</strong></div>
                <TrimFields key={`${selected.clip.id}-${selected.clip.inFrame}-${selected.clip.outFrame}`}
                  clip={selected.clip} asset={selectedAsset} disabled={disabled} onApply={trim} />
                <div className="detail"><span>Timeline position</span><b>{timecode(selected.start)}</b></div>
                <div className="detail"><span>Clip duration</span><b>{timecode(lengthOf(selected.clip))}</b></div>
                <div className="reorder">
                  <button className="secondary" disabled={selectedIndex <= 0 || disabled} aria-label="Move clip earlier" onClick={() => move(-1)}><ChevronLeft size={17} /> Earlier</button>
                  <button className="secondary" disabled={selectedIndex >= timeline.length - 1 || disabled} aria-label="Move clip later" onClick={() => move(1)}>Later <ChevronRight size={17} /></button>
                </div>
                <ClipEffects key={selected.clip.id} clip={selected.clip} luts={project.assets.filter((asset) => asset.kind === 'lut')} disabled={disabled} onChange={changeClip} onFaces={() => void trackFaces()} onBeats={() => void beatCuts()} />
              </div> : <div className="inspector-empty"><Film size={26} strokeWidth={1.4} /><p>Select a clip to adjust its timing.</p></div>}
            </TabsContent>
            <TabsContent value="captions" className="inspector-scroll">
              <CaptionsPanel project={project} asset={selectedAsset} frame={frame} cueSelection={cueSelection} disabled={disabled} claude={providers.claude}
                google={providers.googleStt} gemini={providers.gemini} deepseek={providers.deepseek} edit={editProject} seek={seek} run={runJob} />
            </TabsContent>
            <TabsContent value="create" className="inspector-scroll">
              <CreatePanel disabled={disabled} gemini={providers.gemini} run={runJob} addAsset={add} addLayer={addLayer} applyTemplate={chooseTemplate} />
            </TabsContent>
            <TabsContent value="agent" className="inspector-scroll">
              <AgentPanel project={project} options={providers} disabled={disabled} edit={editProject} propose={propose} run={runJob} />
            </TabsContent>
            <TabsContent value="reels" className="inspector-scroll">
              <ReelsPanel project={project} selected={selectedAsset} settings={providers} disabled={disabled} run={runJob} propose={propose} />
            </TabsContent>
          </Tabs>
        </aside>

        <section className="timeline panel" aria-label="Timeline">
          <div className="panel-title timeline-header">
            <div className="timeline-tools"><strong><Layers size={16} /> Timeline</strong>
              <button className="icon" aria-label="Split at playhead" title="Split at playhead (S)" disabled={!canSplit || disabled} onClick={split}><Scissors size={18} /></button>
              <button className="icon" aria-label="Delete clip" title="Delete clip" disabled={(!selected && !selectedLayer) || disabled} onClick={remove}><Trash2 size={17} /></button>
            </div>
            <div className="zoom">
              <button className="icon" aria-label="Zoom out" disabled={zoom <= 0} onClick={() => setZoom(Math.max(0, zoom - 1))}><Minus size={16} /></button>
              <Slider aria-label="Timeline zoom" className="timeline-slider" min={0} max={10} step={1} value={[zoom]} onValueChange={([level]) => setZoom(level)} />
              <button className="icon" aria-label="Zoom in" disabled={zoom >= 10} onClick={() => setZoom(Math.min(10, zoom + 1))}><Plus size={16} /></button>
            </div>
          </div>
          <div className="timeline-grid">
            <div className="track-labels"><div className="track-label"><Film size={16} /> Video</div>
              {total > 0 && <><div className="track-label compact"><Captions size={15} /> Captions</div>{layerKinds.map((kind) => {
                const Icon = layerIcons[kind]; return <div key={kind} className="track-label compact"><Icon size={15} /> {layerNames[kind]}</div>;
              })}</>}
            </div>
            <div className="timeline-scroll" ref={timelineScroll}>
              <div className="timeline-inner" style={{ width: `${2 ** zoom * 100}%` }}
                onPointerDown={startTimelinePointer}
                onPointerMove={(event) => {
                  const drag = trimDrag.current;
                  if (drag?.pointer === event.pointerId) trimTimeline(drag.target, Math.round((event.clientX - drag.clientX) * drag.scale), false);
                }}
                onPointerUp={(event) => finishTimelineTrim(event, true)}
                onLostPointerCapture={(event) => finishTimelineTrim(event, false)}
                onKeyDown={(event) => {
                  if (!(event.target instanceof HTMLElement) || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
                  const target = trimTarget(event.target);
                  if (!target) return;
                  event.preventDefault();
                  trimTimeline(target, (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? FPS : 1), true);
                }}
                onClick={(event) => {
                  const target = event.target;
                  const item = target instanceof Element ? target.closest<HTMLButtonElement>('[data-frame]') : null;
                  if (!item || trimDrag.current) return;
                  const { clip, cue, layer } = item.dataset;
                  const start = Number(item.dataset.frame);
                  const end = Number(item.dataset.end);
                  const bounds = event.currentTarget.getBoundingClientRect();
                  const at = event.detail && Number.isFinite(end)
                    ? clipBounds(Math.round((event.clientX - bounds.left) / bounds.width * rulerFrames), start, end - 1)
                    : start;
                  if (clip) setSelectedId(clip);
                  if (cue) {
                    const source = timeline.find((entry) => entry.start <= at && at < entry.end && cue.startsWith(entry.clip.id + ':'));
                    if (source) {
                      setSelectedId(source.clip.id);
                      setCueSelection({ assetId: source.clip.assetId, id: cue.slice(source.clip.id.length + 1) });
                    }
                  }
                  setLayerId(layer ?? '');
                  setTab(cue ? 'captions' : 'clip');
                  seek(at);
                }}
                onDragOver={(event) => {
                  const target = event.target;
                  if (!(target instanceof Element)) return;
                  const types = event.dataTransfer.types;
                  if ((types.includes('application/x-ai-clip') && target.closest('[data-clip]')) ||
                    (types.includes('application/x-ai-layer') && target.closest('[data-layer-kind]'))) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                  }
                }}
                onDrop={(event) => {
                  const target = event.target;
                  if (!(target instanceof Element)) return;
                  const clip = target.closest<HTMLElement>('[data-clip]');
                  const draggedClip = event.dataTransfer.getData('application/x-ai-clip');
                  if (clip?.dataset.clip && draggedClip) {
                    event.preventDefault();
                    event.stopPropagation();
                    moveTimelineClip(draggedClip, clip.dataset.clip);
                    return;
                  }
                  const lane = target.closest<HTMLElement>('[data-layer-kind]');
                  const draggedLayer = event.dataTransfer.getData('application/x-ai-layer');
                  if (!lane || !draggedLayer) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const bounds = lane.getBoundingClientRect();
                  const grip = Number(event.dataTransfer.getData('application/x-ai-layer-offset')) || 0;
                  moveLayer(draggedLayer, Math.round((event.clientX - bounds.left) / bounds.width * rulerFrames) - grip);
                }}>
                <TimelineRuler frame={frame} total={total} rulerFrames={rulerFrames} scroll={timelineScroll} zoom={zoom} seek={seek} onScrub={scrub} />
                <TimelineTracks entries={timeline} assets={assets} cues={cueMarkers} layers={project.layers}
                  selectedClip={layerId ? undefined : selected?.clip.id} selectedLayer={layerId} trim={trimPreview} rulerFrames={rulerFrames} disabled={disabled} />
                {total > 0 && <div className="playhead multi-playhead" aria-hidden="true"
                  style={{ '--playhead-progress': frame / rulerFrames } as CSSProperties} />}
              </div>
            </div>
          </div>
        </section>
      </main>
      <footer className="statusbar">
        <span className="status-project">{timeline.length} {timeline.length === 1 ? 'clip' : 'clips'} <span className="status-divider" /> 30 fps</span>
        <span className="status-operation" role="status">{busy && <LoaderCircle size={13} className="working-spinner" />}
          {busy ?? (saveStatus || `${exportWidth} × ${exportHeight} · ${aspect}`)}
        </span>
      </footer>
      <AnimatePresence initial={false}>
        {draft && <motion.div key="draft" className="draft-notice" role="status"
          initial={{ opacity: 0, y: 9 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 7 }} transition={{ duration: .18 }}>
          <div className="draft-icon"><Sparkles size={17} /></div>
          <div className="draft-copy"><strong>{draft.changed ? 'Edit proposal' : 'Edit review'}</strong><p>{draft.summary}</p>
            {draft.changed && <AssetCredits project={project} />}
            <div className="two-actions">
              {draft.changed && <><Button disabled={!!busy} onClick={() => settleDraft(true)}>Accept edit</Button>
                <Button variant="outline" disabled={!!busy} onClick={() => void exportVideo(true)}>Render draft</Button></>}
              <Button variant="ghost" disabled={!!busy} onClick={() => settleDraft(false)}>{draft.changed ? 'Discard' : 'Close review'}</Button>
            </div>
          </div>
        </motion.div>}
        {error && <motion.div key="error" className="toast" role="alert"
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: .16 }}>
          <AlertCircle size={17} /><span>{error}</span><ToolButton label="Dismiss error" onClick={() => setError('')}><X size={16} /></ToolButton>
        </motion.div>}
        {dragging && <motion.div key="drop" className="drop-overlay" onDragLeave={() => setDragging(false)}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .12 }}>
          <Upload size={34} /><strong>Drop media to import</strong>
        </motion.div>}
      </AnimatePresence>
      <Dialog open={Boolean(rendered)} onOpenChange={(open) => { if (!open) setRendered(''); }}>
        <DialogContent className="rendered-dialog" showCloseButton={false}>
          <div className="panel-title">
            <DialogTitle>Rendered preview</DialogTitle>
            <DialogClose asChild><Button variant="ghost" size="icon-sm" aria-label="Close rendered preview"><X size={18} /></Button></DialogClose>
          </div>
          <DialogDescription className="sr-only">Watch the rendered timeline with graphics and audio.</DialogDescription>
          {rendered && <video src={rendered} controls autoPlay playsInline />}
        </DialogContent>
      </Dialog>
    </div>
    </TooltipProvider></MotionConfig>
  );
}

function TrimFields({ clip, asset, disabled, onApply }: {
  clip: Clip; asset: Asset; disabled: boolean; onApply: (start: number, end: number) => string;
}) {
  const [start, setStart] = useState((clip.inFrame / FPS).toFixed(3));
  const [end, setEnd] = useState((clip.outFrame / FPS).toFixed(3));
  const [error, setError] = useState('');
  return <form onSubmit={(event) => {
    event.preventDefault();
    setError(onApply(Math.round(Number(start) * FPS), Math.round(Number(end) * FPS)));
  }}>
    <div className="trim-heading"><strong>Source trim</strong><small>{(asset.frames / FPS).toFixed(3)}s</small></div>
    <div className="trim-fields">
      <label>In (s)<input required type="number" step="0.001" min="0" max={(asset.frames / FPS).toFixed(3)} value={start} onChange={(event) => setStart(event.target.value)} /></label>
      <label>Out (s)<input required type="number" step="0.001" min="0" max={(asset.frames / FPS).toFixed(3)} value={end} onChange={(event) => setEnd(event.target.value)} /></label>
    </div>
    {error && <p className="field-error" role="alert">{error}</p>}
    <button className="secondary trim-submit" disabled={disabled} type="submit"><Scissors size={16} /> Apply trim</button>
  </form>;
}
