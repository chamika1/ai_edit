'use client';

import { memo, useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { Film } from 'lucide-react';
import { assetUrl, FPS, layout, lengthOf, timecode, type Asset } from '@/lib/project';
import { layerKinds, type Cue, type Layer } from '@/lib/studio';
import { layerNames } from './studio-controls';

export type TrimTarget = { id: string; kind: 'clip' | 'layer'; edge: 'start' | 'end' };
export type TrackTrim = TrimTarget & { start: number; end: number };

function TrimGrips({ id, kind }: Pick<TrimTarget, 'id' | 'kind'>) {
  return (['start', 'end'] as const).map((edge) => <button className="trim-grip" type="button" key={edge}
    aria-label={`Trim ${kind} ${edge}`} title={`Trim ${edge} · drag or use arrow keys`}
    data-trim={edge} data-trim-kind={kind} data-trim-id={id} />);
}

type Tracks = {
  entries: ReturnType<typeof layout>;
  assets: Map<string, Asset>;
  cues: Cue[];
  layers?: Layer[];
  selectedClip?: string;
  selectedLayer?: string;
  rulerFrames: number;
  trim?: TrackTrim;
  disabled: boolean;
};

export const TimelineTracks = memo(function TimelineTracks({
  entries, assets, cues, layers, selectedClip, selectedLayer, rulerFrames, trim, disabled,
}: Tracks) {
  const percent = (frames: number) => `${frames / rulerFrames * 100}%`;
  const ghosts = (kind: 'clip' | 'layer', ids: string[]) => {
    if (!trim || trim.kind !== kind || !ids.includes(trim.id)) return null;
    const left = Math.max(0, trim.start);
    return <span className="trim-ghost" data-edge={trim.edge} aria-hidden="true"
      style={{ left: percent(left), width: percent(Math.max(1, Math.min(rulerFrames, trim.end) - left)) }} />;
  };
  return <>
    <div className="lane video-lane">
      {entries.map((entry) => {
        const asset = assets.get(entry.clip.assetId);
        const selected = selectedClip === entry.clip.id;
        return <div key={entry.clip.id} className="track-position" style={{ left: percent(entry.start), width: percent(lengthOf(entry.clip)) }}>
          <button className={`clip ${selected ? 'selected' : ''}`}
          style={{ backgroundImage: `url("${assetUrl(entry.clip.assetId, 'poster')}")` }}
          aria-label={`Select ${asset?.name ?? 'clip'} at ${timecode(entry.start)}`}
          aria-current={selectedClip === entry.clip.id ? 'true' : undefined}
          title={`${asset?.name ?? 'Clip'} · ${timecode(lengthOf(entry.clip))}`}
          draggable={!disabled} data-clip={entry.clip.id} data-frame={entry.start} data-end={entry.end}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('application/x-ai-clip', entry.clip.id);
          }}>
            <span><Film size={13} /> {asset?.name}</span>
          </button>
          {selected && !disabled && <TrimGrips id={entry.clip.id} kind="clip" />}
        </div>;
      })}
      {trim?.kind === 'clip' && ghosts('clip', entries.map(({ clip }) => clip.id))}
      {!entries.length && <span className="lane-empty">Imported videos appear on this track</span>}
    </div>
    {!!entries.length && <>
      <div className="lane compact" aria-label="Captions track">
        {cues.map((cue) => <button key={cue.id} className="track-item caption-item" title={cue.text}
          style={{ left: percent(cue.start), width: percent(cue.end - cue.start) }}
          data-cue={cue.id} data-frame={cue.start} data-end={cue.end}>{cue.text}</button>)}
      </div>
      {layerKinds.map((kind) => {
        const track = layers?.filter((layer) => layer.kind === kind) ?? [];
        return <div key={kind} className="lane compact" aria-label={layerNames[kind]} data-layer-kind={kind}>
          {track.map((layer) => {
            const selected = layer.id === selectedLayer;
            return <div key={layer.id} className="track-position" style={{ left: percent(layer.start), width: percent(layer.end - layer.start) }}>
              <button className={`track-item ${kind}-item ${selected ? 'selected' : ''}`}
                draggable={!disabled} data-layer={layer.id} data-frame={layer.start} data-end={layer.end}
                aria-current={selected ? 'true' : undefined}
                onDragStart={(event) => {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  const grip = Math.max(0, Math.round((event.clientX - bounds.left) / bounds.width * (layer.end - layer.start)));
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('application/x-ai-layer', layer.id);
                  event.dataTransfer.setData('application/x-ai-layer-offset', String(grip));
                }}>
                {layer.kind === 'text' ? layer.text : 'assetId' in layer ? assets.get(layer.assetId)?.name : layer.look}
              </button>
              {selected && !disabled && <TrimGrips id={layer.id} kind="layer" />}
            </div>;
          })}
          {trim?.kind === 'layer' && ghosts('layer', track.map((layer) => layer.id))}
        </div>;
      })}
    </>}
  </>;
});

export function TimelineRuler({ frame, total, rulerFrames, scroll, zoom, seek, onScrub }: {
  frame: number;
  total: number;
  rulerFrames: number;
  scroll: RefObject<HTMLDivElement | null>;
  zoom: number;
  seek: (frame: number, reveal?: boolean) => void;
  onScrub: (active: boolean) => void;
}) {
  const ticks = useRef<HTMLDivElement>(null);
  const pending = useRef(0);
  const pointer = useRef<number | null>(null);
  const measuredZoom = useRef(zoom);
  const position = useRef(frame);
  useEffect(() => { position.current = frame; }, [frame]);
  useEffect(() => () => cancelAnimationFrame(pending.current), []);
  useEffect(() => {
    const view = scroll.current;
    const row = ticks.current;
    if (!view || !row) return;
    if (measuredZoom.current !== zoom) {
      const center = position.current / rulerFrames * row.clientWidth;
      view.scrollLeft = Math.max(0, center - view.clientWidth * .45);
      measuredZoom.current = zoom;
    }
  }, [zoom, rulerFrames, scroll]);

  // Only draw tick labels around the visible portion at high zoom.
  useEffect(() => {
    const view = scroll.current;
    const row = ticks.current;
    if (!view || !row) return;
    let handle = 0;
    let lastMarks = '';
    let viewportWidth = view.clientWidth;
    function paint() {
      if (!view || !row || !row.clientWidth) return;
      const width = row.clientWidth;
      if (zoom > 0 && viewportWidth !== view.clientWidth) {
        view.scrollLeft = Math.max(0, position.current / rulerFrames * width - view.clientWidth * .45);
      }
      viewportWidth = view.clientWidth;
      const scale = rulerFrames / width;
      const minimum = Math.max(1, 94 * scale);
      const choices = [1, 3, 6, 15, 30, 60, 150, 300, 450, 900, 1800, 3600, 9000, 18000, 36000];
      const step = choices.find((value) => value >= minimum) ?? Math.ceil(minimum / 36000) * 36000;
      const first = Math.max(0, Math.floor(view.scrollLeft * scale / step) - 1);
      const last = Math.min(Math.floor(rulerFrames / step), Math.ceil((view.scrollLeft + view.clientWidth) * scale / step));
      const range = `${first}:${last}:${step}`;
      if (range === lastMarks) return;
      lastMarks = range;
      const marks = document.createDocumentFragment();
      for (let index = first; index <= last; index++) {
        const mark = document.createElement('span');
        const at = index * step;
        mark.textContent = step < FPS ? timecode(at) : timecode(at).slice(0, -3);
        mark.style.left = `${at / rulerFrames * 100}%`;
        mark.dataset.end = String(at === rulerFrames);
        marks.appendChild(mark);
      }
      row.replaceChildren(marks);
    }
    function repaint() {
      cancelAnimationFrame(handle);
      handle = requestAnimationFrame(paint);
    }
    const observer = new ResizeObserver(repaint);
    observer.observe(view);
    view.addEventListener('scroll', repaint, { passive: true });
    paint();
    return () => {
      observer.disconnect();
      view.removeEventListener('scroll', repaint);
      cancelAnimationFrame(handle);
    };
  }, [rulerFrames, scroll, zoom]);

  function readPointer(event: PointerEvent<HTMLInputElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Math.round((event.clientX - bounds.left) / bounds.width * rulerFrames);
  }

  return <div className="ruler">
    <div className="ruler-labels" ref={ticks} aria-hidden="true" />
    <input type="range" aria-label="Timeline playhead" aria-valuetext={timecode(frame)} min={0} max={total}
      value={frame} disabled={!total} onChange={(event) => seek(Number(event.target.value))}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = event.pointerId;
        onScrub(true);
        seek(readPointer(event), false);
      }}
      onPointerMove={(event) => {
        if (event.pointerId !== pointer.current) return;
        const target = readPointer(event);
        cancelAnimationFrame(pending.current);
        pending.current = requestAnimationFrame(() => seek(target, false));
      }}
      onPointerUp={(event) => {
        if (event.pointerId !== pointer.current) return;
        cancelAnimationFrame(pending.current);
        pointer.current = null;
        seek(readPointer(event), false);
        onScrub(false);
      }}
      onLostPointerCapture={(event) => {
        if (event.pointerId !== pointer.current) return;
        cancelAnimationFrame(pending.current);
        pointer.current = null;
        onScrub(false);
      }} />
  </div>;
}
