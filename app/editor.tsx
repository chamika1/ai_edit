'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clapperboard, Download, Film, FolderOpen, Maximize, Pause, Play,
  Plus, Redo2, Scissors, SkipBack, SkipForward, Trash2, Undo2, Upload, Video,
  Volume2, VolumeX, Minus, ChevronLeft, ChevronRight, X,
} from 'lucide-react';
import {
  type Asset, type Clip, type Project, assetUrl, emptyProject, FPS, layout, lengthOf, makeClip,
  MAX_CLIPS, MAX_FRAMES, MAX_UPLOAD, replaceClips, splitClip, timecode, trimClip,
} from '@/lib/project';

const key = 'ai-edit-project-v1';
type History = { past: Project[]; current: Project; future: Project[] };

function useProject() {
  const [history, setHistory] = useState<History>({ past: [], current: emptyProject, future: [] });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const current: Project = JSON.parse(raw);
        if (current.version === 1 && Array.isArray(current.assets) && current.tracks?.[0]?.type === 'video'
          && Array.isArray(current.tracks[0].clips)) {
          setHistory({ past: [], current, future: [] });
        }
      }
    } catch {
      // A faulty saved session should still open an editor.
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) {
      try { localStorage.setItem(key, JSON.stringify(history.current)); } catch { /* Storage may be disabled. */ }
    }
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
  const project = history.current;
  const timeline = useMemo(() => layout(project), [project]);
  const total = timeline.at(-1)?.end ?? 0;
  const assets = useMemo(() => new Map(project.assets.map((asset) => [asset.id, asset])), [project]);
  const [selectedId, setSelectedId] = useState('');
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<'upload' | 'export' | null>(null);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const seekFrame = useRef(0);
  const operation = useRef(false);
  const frame = Math.min(position, total);
  const active = timeline.find((entry) => entry.start <= frame && frame < entry.end) ?? timeline.at(-1);
  const selected = timeline.find((entry) => entry.clip.id === selectedId) ?? active;
  const selectedAsset = selected && assets.get(selected.clip.assetId);
  const activeAsset = active && assets.get(active.clip.assetId);
  const currentSource = active ? active.clip.inFrame + Math.min(frame, active.end - 1) - active.start : 0;
  const sourceAtMount = useRef(currentSource);

  function seek(value: number) {
    const next = Math.max(0, Math.min(total, Math.round(value)));
    const entry = timeline.find((candidate) => candidate.start <= next && next < candidate.end) ?? timeline.at(-1);
    seekFrame.current = next;
    setPosition(next);
    if (entry && entry.clip.id === active?.clip.id && video.current?.readyState) {
      video.current.currentTime = (entry.clip.inFrame + Math.min(next, entry.end - 1) - entry.start) / FPS;
    }
  }

  function stopEdit() {
    video.current?.pause();
    setPlaying(false);
    setError('');
  }

  function onReady(element: HTMLVideoElement) {
    element.currentTime = sourceAtMount.current / FPS;
    if (playing) void element.play().catch(() => setPlaying(false));
  }

  useEffect(() => {
    if (!playing || !active) return;
    let request = 0;
    const update = () => {
      const element = video.current;
      if (element && !element.seeking && element.readyState >= 2) {
        const sourceFrame = Math.floor(element.currentTime * FPS + 0.001);
        if (sourceFrame >= active.clip.outFrame || element.ended) {
          element.pause();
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
  }, [active, playing, total]);

  function togglePlayback() {
    const element = video.current;
    if (!element || !active) return;
    if (playing) {
      element.pause();
      setPlaying(false);
      return;
    }
    if (frame >= total) {
      seek(0);
      if (active !== timeline[0]) {
        setPlaying(true);
        return;
      }
    }
    setPlaying(true);
    if (element.readyState) {
      void element.play().catch(() => {
        setPlaying(false);
        setError('Could not start playback.');
      });
    }
  }

  function add(asset: Asset, imported = false) {
    const hasRoom = timeline.length < MAX_CLIPS && total + asset.frames <= MAX_FRAMES;
    if (!hasRoom && !imported) {
      setError('The timeline supports up to 50 clips and 10 minutes.');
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
    if (!file || operation.current || !history.ready) return;
    if (file.size > MAX_UPLOAD) { setError('Choose a video under 200 MB.'); return; }
    operation.current = true;
    setBusy('upload');
    setError('');
    try {
      const response = await fetch('/api/assets', {
        method: 'POST',
        headers: { 'x-file-name': encodeURIComponent(file.name) },
        body: file,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      add(data, true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Upload failed.');
    } finally {
      operation.current = false;
      setBusy(null);
    }
  }

  async function exportVideo() {
    if (!total || operation.current) return;
    operation.current = true;
    stopEdit();
    setBusy('export');
    try {
      const response = await fetch('/api/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(project),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'ai-edit-export.mp4';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Export failed.');
    } finally {
      operation.current = false;
      setBusy(null);
    }
  }

  function split() {
    if (!active) return;
    const rightId = crypto.randomUUID();
    const next = splitClip(project, active.clip.id, frame, rightId);
    if (next === project) return;
    stopEdit();
    history.edit(() => next);
    setSelectedId(rightId);
  }

  function remove() {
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
    if ((layout(next).at(-1)?.end ?? 0) > MAX_FRAMES) return 'Keep the timeline within 10 minutes.';
    stopEdit();
    history.edit(() => next);
    setPosition(selected.start);
    return '';
  }

  function undo() { stopEdit(); history.undo(); }
  function redo() { stopEdit(); history.redo(); }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (busy || (event.target instanceof HTMLElement && /INPUT|TEXTAREA|BUTTON/.test(event.target.tagName))) return;
      if (event.code === 'Space') { event.preventDefault(); togglePlayback(); }
      else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo(); else undo();
      } else if (event.key.toLowerCase() === 's' && !event.ctrlKey && !event.metaKey) split();
      else if (event.key === 'Delete') remove();
      else if (event.key === 'ArrowLeft') { event.preventDefault(); seek(frame - 1); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); seek(frame + 1); }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });

  const activeKey = active ? `${active.clip.id}-${active.clip.inFrame}-${active.clip.outFrame}-${active.start}` : '';
  const lastKey = useRef('');
  if (activeKey !== lastKey.current) {
    sourceAtMount.current = currentSource;
    lastKey.current = activeKey;
  }

  const rulerSeconds = Math.max(12, Math.ceil(total / FPS));
  const tickStep = Math.max(1, Math.ceil(rulerSeconds / 12));
  const ticks = Array.from({ length: Math.floor(rulerSeconds / tickStep) + 1 }, (_, index) => index * tickStep);
  const rulerFrames = rulerSeconds * FPS;
  const ratio = (value: number) => `${value / rulerFrames * 100}%`;
  const selectedIndex = timeline.findIndex((entry) => entry.clip.id === selected?.clip.id);
  const canSplit = !!active && frame > active.start && frame < active.end && timeline.length < MAX_CLIPS;

  return (
    <div className="studio" onDragOver={(event) => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      if (!busy) setDragging(true);
    }} onDrop={(event) => { event.preventDefault(); setDragging(false); void importVideo(event.dataTransfer.files[0]); }}>
      <header className="topbar">
        <div className="brand"><span className="brand-mark"><Clapperboard size={21} /></span><span>AI Edit<span className="brand-studio"> Studio</span></span></div>
        <div className="project-title">Untitled project<span>{history.ready ? 'Local project' : 'Loading project'}</span></div>
        <div className="top-actions">
          <button title="Undo (Ctrl+Z)" aria-label="Undo" className="icon" onClick={undo} disabled={!history.past.length || !!busy}><Undo2 size={18} /></button>
          <button title="Redo (Ctrl+Shift+Z)" aria-label="Redo" className="icon" onClick={redo} disabled={!history.future.length || !!busy}><Redo2 size={18} /></button>
          <button className="primary" disabled={!total || !!busy} onClick={exportVideo}><Download size={17} />{busy === 'export' ? 'Exporting…' : 'Export MP4'}</button>
        </div>
      </header>

      <main className="workspace">
        <aside className="media panel" aria-label="Media library">
          <div className="panel-title"><span><FolderOpen size={18} /> Media</span><span className="secondary-text">{project.assets.length}</span></div>
          <div className="media-content">
            <button className="upload" onClick={() => input.current?.click()} disabled={!!busy || !history.ready}>
              <span className="upload-icon"><Upload size={20} /></span>
              <strong>{busy === 'upload' ? 'Preparing video…' : 'Import video'}</strong>
              <small>Click to browse or drop a file</small>
            </button>
            <input ref={input} type="file" accept="video/*,.mkv,.mov,.webm" hidden onChange={(event) => {
              void importVideo(event.target.files?.[0]);
              event.target.value = '';
            }} />
            <div className="asset-list">
              {project.assets.map((asset) => <div className="asset" key={asset.id}>
                <div className="asset-thumb" style={{ backgroundImage: `url("${assetUrl(asset.id, 'poster')}")` }}><Film size={15} /></div>
                <div className="asset-info"><strong title={asset.name}>{asset.name}</strong><small>{timecode(asset.frames)}</small></div>
                <button className="icon" aria-label={`Add ${asset.name} to timeline`} title="Add to timeline" onClick={() => add(asset)} disabled={!!busy}><Plus size={17} /></button>
              </div>)}
            </div>
          </div>
        </aside>

        <section className="preview panel" aria-label="Preview">
          <div className="panel-title"><span>Preview</span><span className="format">16:9</span></div>
          <div className="stage" ref={stage}>
            <div className="canvas">
              {active && activeAsset ? <video key={activeKey} ref={video} src={assetUrl(activeAsset.id)} playsInline muted={muted}
                preload="auto" onLoadedMetadata={(event) => onReady(event.currentTarget)}
                onError={() => { setPlaying(false); setError('This media is no longer available. Import it again to continue.'); }}
              /> : <div className="empty-preview"><span><Video size={30} strokeWidth={1.5} /></span><strong>Start with a video</strong><p>Import footage to preview and edit it here.</p><button className="secondary" onClick={() => input.current?.click()} disabled={!!busy || !history.ready}><Plus size={16} /> Import video</button></div>}
            </div>
          </div>
          <div className="transport">
            <div className="clock"><b>{timecode(frame)}</b><span> / {timecode(total)}</span></div>
            <div className="transport-buttons">
              <button className="icon" aria-label="Go to start" disabled={!total} onClick={() => seek(0)}><SkipBack size={18} /></button>
              <button className="icon play" aria-label={playing ? 'Pause' : 'Play'} disabled={!total} onClick={togglePlayback}>{playing ? <Pause size={19} /> : <Play size={19} />}</button>
              <button className="icon" aria-label="Go to end" disabled={!total} onClick={() => seek(total)}><SkipForward size={18} /></button>
            </div>
            <div className="view-buttons">
              <button className="icon" aria-label={muted ? 'Unmute' : 'Mute'} disabled={!total} onClick={() => setMuted(!muted)}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
              <button className="icon" aria-label="Full screen" disabled={!total} onClick={() => { void stage.current?.requestFullscreen().catch(() => setError('Full screen is unavailable.')); }}><Maximize size={17} /></button>
            </div>
          </div>
        </section>

        <aside className="inspector panel" aria-label="Clip inspector">
          <div className="panel-title"><span>Inspector</span></div>
          {selected && selectedAsset ? <div className="inspector-body">
            <div className="clip-name"><Film size={17} /><strong title={selectedAsset.name}>{selectedAsset.name}</strong></div>
            <TrimFields key={`${selected.clip.id}-${selected.clip.inFrame}-${selected.clip.outFrame}`}
              clip={selected.clip} asset={selectedAsset} disabled={!!busy} onApply={trim} />
            <div className="detail"><span>Timeline position</span><b>{timecode(selected.start)}</b></div>
            <div className="detail"><span>Clip duration</span><b>{timecode(lengthOf(selected.clip))}</b></div>
            <div className="reorder">
              <button className="secondary" disabled={selectedIndex <= 0 || !!busy} aria-label="Move clip earlier" onClick={() => move(-1)}><ChevronLeft size={17} /> Earlier</button>
              <button className="secondary" disabled={selectedIndex >= timeline.length - 1 || !!busy} aria-label="Move clip later" onClick={() => move(1)}>Later <ChevronRight size={17} /></button>
            </div>
          </div> : <div className="inspector-empty"><Film size={26} strokeWidth={1.4} /><p>Select a clip to adjust its timing.</p></div>}
        </aside>

        <section className="timeline panel" aria-label="Timeline">
          <div className="panel-title timeline-header">
            <div className="timeline-tools"><strong>Timeline</strong>
              <button className="icon" aria-label="Split at playhead" title="Split at playhead (S)" disabled={!canSplit || !!busy} onClick={split}><Scissors size={18} /></button>
              <button className="icon" aria-label="Delete clip" title="Delete clip" disabled={!selected || !!busy} onClick={remove}><Trash2 size={17} /></button>
            </div>
            <div className="zoom">
              <button className="icon" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom - 0.5))}><Minus size={16} /></button>
              <input aria-label="Timeline zoom" type="range" min="1" max="4" step="0.5" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
              <button className="icon" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom(Math.min(4, zoom + 0.5))}><Plus size={16} /></button>
            </div>
          </div>
          <div className="timeline-grid">
            <div className="track-label"><Film size={16} /> Video</div>
            <div className="timeline-scroll">
              <div className="timeline-inner" style={{ width: `${zoom * 100}%` }}>
                <div className="ruler">
                  {ticks.map((seconds) => <span key={seconds} style={{ left: ratio(seconds * FPS) }}>{timecode(seconds * FPS).slice(0, 5)}</span>)}
                  <input type="range" aria-label="Timeline playhead" min="0" max={rulerFrames} value={frame} disabled={!total} onChange={(event) => seek(Number(event.target.value))} />
                </div>
                <div className="lane" onPointerDown={(event) => {
                  if (event.target !== event.currentTarget || !total) return;
                  const bounds = event.currentTarget.getBoundingClientRect();
                  seek((event.clientX - bounds.left) / bounds.width * rulerFrames);
                }}>
                  {timeline.map((entry) => {
                    const asset = assets.get(entry.clip.assetId);
                    return <button className={`clip ${selected?.clip.id === entry.clip.id ? 'selected' : ''}`} key={entry.clip.id}
                      style={{ left: ratio(entry.start), width: ratio(lengthOf(entry.clip)), backgroundImage: `url("${assetUrl(entry.clip.assetId, 'poster')}")` }}
                      aria-label={`Select ${asset?.name ?? 'clip'} at ${timecode(entry.start)}`}
                      title={`${asset?.name ?? 'Clip'} · ${timecode(lengthOf(entry.clip))}`}
                      onClick={() => { setSelectedId(entry.clip.id); seek(entry.start); }}>
                      <span><Film size={13} /> {asset?.name}</span>
                    </button>;
                  })}
                  {!total && <span className="lane-empty">Imported videos appear on this track</span>}
                </div>
                {total > 0 && <div className="playhead" style={{ left: ratio(frame) }} />}
              </div>
            </div>
          </div>
        </section>
      </main>
      <footer className="statusbar"><span>{timeline.length} {timeline.length === 1 ? 'clip' : 'clips'} · 30 fps</span><span>{busy === 'upload' ? 'Preparing media' : busy === 'export' ? 'Rendering MP4' : '720p MP4 export'}</span></footer>
      {error && <div className="toast" role="alert">{error}<button className="icon" aria-label="Dismiss error" onClick={() => setError('')}><X size={17} /></button></div>}
      {dragging && <div className="drop-overlay" onDragLeave={() => setDragging(false)}><Upload size={34} /><strong>Drop video to import</strong></div>}
    </div>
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
