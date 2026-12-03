import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { alphaPath, sourcePath } from './assets.server';
import { dimensions, encoding, ffmpeg } from './media.server';
import { type Asset, type Project, FPS, layout, lengthOf } from './project';
import { type AudioLayer, type VideoLayer, type ExportOptions, type FrameFit, type Look, renderSize, seconds } from './studio';
import { overlayProps, type OverlayProps } from './visuals';
import { captionAss } from './subtitles.server';
import { runPython, runTool } from './tools.server';

const cutEffects = {
  fade: 'fade', slide: 'slideleft', zoom: 'zoomin', glitch: 'pixelize', whip: 'smoothleft', dissolve: 'dissolve',
};

const looks: Record<Look, string[]> = {
  original: [],
  cinematic: ['eq=contrast=1.12:saturation=0.77:brightness=-0.025'],
  mono: ['hue=s=0'],
  warm: ['colorbalance=rs=0.10:bs=-0.09:rm=0.04:bm=-0.04'],
  vivid: ['eq=saturation=1.38:contrast=1.08'],
  grain: ['noise=alls=11:allf=t+u'],
};

export const outputTypes = {
  mp4: { extension: 'mp4', mime: 'video/mp4' },
  mov: { extension: 'mov', mime: 'video/quicktime' },
  webm: { extension: 'webm', mime: 'video/webm' },
  gif: { extension: 'gif', mime: 'image/gif' },
  transparent: { extension: 'webm', mime: 'video/webm' },
};

function frameVideo(clip: Project['tracks'][0]['clips'][number], width: number, height: number, fit: FrameFit) {
  const reframe = clip.options?.reframe && width < height * 16 / 9;
  if (!reframe && fit === 'fit') {
    return `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  }
  const options = clip.options;
  const samples = reframe ? (options?.faces ?? []).filter((face) => face.id === (options?.subject ?? options?.faces?.[0]?.id)) : [];
  const stride = Math.max(1, Math.ceil(samples.length / 80));
  const keyframes = samples.filter((_, index) => index % stride === 0);

  function axis(coordinate: 'x' | 'y') {
    const horizontal = coordinate === 'x';
    const size = horizontal ? 'iw' : 'ih';
    const output = horizontal ? 'ow' : 'oh';
    const coverage = horizontal ? 'min(1,iw*9/(ih*16))' : 'min(1,ih*16/(iw*9))';
    const center = (sample: typeof samples[number]) => sample[coordinate] + sample[horizontal ? 'w' : 'h'] / 2;
    if (!keyframes.length) return `(${size}-${output})/2`;
    let position = String(center(keyframes.at(-1)!));
    for (let index = keyframes.length - 2; index >= 0; index--) {
      const a = keyframes[index];
      const b = keyframes[index + 1];
      if (b.frame <= a.frame) continue;
      const begin = a.frame - clip.inFrame;
      position = `if(lt(n,${b.frame - clip.inFrame}),${center(a)}+(${center(b) - center(a)})*clip((n-(${begin}))/${b.frame - a.frame},0,1),${position})`;
    }
    return `clip(((${position}-.5)/${coverage}+.5)*${size}-${output}/2,0,${size}-${output})`;
  }

  return `scale=${width}:${height}:force_original_aspect_ratio=increase:force_divisible_by=2,crop=${width}:${height}:x='${axis('x')}':y='${axis('y')}',setsar=1`;
}

async function baseVideo(project: Project, assets: Map<string, Asset>, folder: string, frames: number, width: number, height: number) {
  const items = layout(project).filter((entry) => entry.start < frames);
  const inputs: string[] = [];
  const indices = new Map<string, number>();
  const graph: string[] = [];
  const stagedLuts = new Map<string, string>();
  async function lutFilter(id: string) {
    const existing = stagedLuts.get(id);
    if (existing) return existing;
    const asset = assets.get(id)!;
    const filename = `lut-${id}.${asset.extension}`;
    await copyFile(sourcePath(asset), join(folder, filename));
    const filter = `lut3d=file=${filename}:interp=tetrahedral`;
    stagedLuts.set(id, filter);
    return filter;
  }
  let inputCount = 0;

  function input(path: string, seek = 0, reuse = true, decoder?: string) {
    const key = `${path}:${seek}:${decoder ?? ''}`;
    const existing = indices.get(key);
    if (reuse && existing !== undefined) return existing;
    const index = inputCount++;
    inputs.push('-threads', '2', ...(seek ? ['-ss', String(seek)] : []), ...(decoder ? ['-c:v', decoder] : []), '-i', path);
    indices.set(key, index);
    return index;
  }

  for (const [i, item] of items.entries()) {
    const clip = item.clip;
    const span = Math.min(lengthOf(clip), frames - item.start);
    const end = clip.inFrame + span;
    const asset = assets.get(clip.assetId)!;
    const source = sourcePath(asset);
    const seek = clip.inFrame > 15 * FPS ? Math.floor(clip.inFrame / FPS) : 0;
    const audioIn = clip.inFrame - seek * FPS;
    const audio = input(source, seek);
    let visual = audio;
    let visualIn = audioIn;
    let native = asset.native;
    const options = clip.options;
    if (options?.background || (options?.blur && options.faces?.length)) {
      const target = join(folder, `faces-${i}.mp4`);
      const data = join(folder, `faces-${i}.json`);
      const prepared = native ? join(folder, `prepared-${i}.mp4`) : source;
      if (native) {
        await ffmpeg(['-ss', seconds(clip.inFrame), '-i', source, '-an', '-t', seconds(span),
          '-vf', `${dimensions},fps=30`, '-c:v', 'libx264', '-preset', 'ultrafast', '-threads', '2', prepared]);
      }
      await writeFile(data, JSON.stringify({
        start: native ? 0 : clip.inFrame, end: native ? span : end,
        faces: options.blur ? (options.faces ?? []).map((face) => native ? { ...face, frame: face.frame - clip.inFrame } : face) : [],
        ids: options.blurIds, mode: options.blur, background: options.background,
      }));
      await runPython('render-faces.py', [prepared, target, data], 12 * 60 * 60_000);
      visual = input(target, 0, false);
      visualIn = 0;
      native = false;
    }
    const treatments = [...looks[options?.look ?? 'original']];
    if (options?.lutId) treatments.push(await lutFilter(options.lutId));
    graph.push(
      `[${visual}:v]${[
        ...(native ? ['fps=30', dimensions] : []),
        `trim=start_frame=${visualIn}:end_frame=${visualIn + span}`, 'setpts=PTS-STARTPTS',
        frameVideo(clip, width, height, project.frameFit ?? 'fit'), ...treatments, 'format=yuv444p', 'fps=30', 'settb=1/30',
      ].join(',')}[clip${i}]`,
      `[${audio}:a]${[
        ...(asset.native ? ['aresample=48000', 'aformat=channel_layouts=stereo'] : []),
        `atrim=start_sample=${audioIn * 1600}:end_sample=${(audioIn + span) * 1600}`, 'asetpts=PTS-STARTPTS',
        ...(options?.denoise ? ['highpass=f=85', 'afftdn=nf=-30'] : []),
        `volume=${options?.volume ?? 1}`, 'apad', `atrim=end_sample=${span * 1600}`,
      ].join(',')}[a${i}]`,
    );
  }

  for (const [i, item] of items.entries()) {
    const next = items[i + 1];
    const transition = item.clip.options?.transition ?? 'cut';
    const useTransition = i > 0 && transition !== 'cut' && Math.min(lengthOf(item.clip), frames - item.start) >= 7;
    const nextTransition = next?.clip.options?.transition ?? 'cut';
    const nextUsesTransition = next && nextTransition !== 'cut' && Math.min(lengthOf(next.clip), frames - next.start) >= 7;
    if (useTransition) {
      graph.push(`[tail${i - 1}][clip${i}]xfade=transition=${cutEffects[transition]}:duration=0.2:offset=0,settb=1/30,setpts=N[treated${i}]`);
    } else {
      graph.push(`[clip${i}]null[treated${i}]`);
    }
    if (nextUsesTransition) {
      graph.push(`[treated${i}]split=2[v${i}][tailinput${i}]`);
      graph.push(`[tailinput${i}]trim=start_frame=${lengthOf(item.clip) - 1},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop=6,fps=30,settb=1/30[tail${i}]`);
    } else {
      graph.push(`[treated${i}]null[v${i}]`);
    }
  }

  const videoAdjustments: string[] = [];
  for (const layer of project.layers ?? []) {
    if (layer.kind !== 'adjustment') continue;
    const filters = [...looks[layer.look]];
    if (layer.lutId) filters.push(await lutFilter(layer.lutId));
    videoAdjustments.push(...filters.map((effect) => `${effect}:enable='gte(t,${seconds(layer.start)})*lt(t,${seconds(layer.end)})'`));
  }
  graph.push(`${items.map((_, index) => `[v${index}][a${index}]`).join('')}concat=n=${items.length}:v=1:a=1[cut][dialogue]`);
  graph.push(`[cut]${['settb=1/30', 'setpts=N', ...videoAdjustments, 'format=yuv420p'].join(',')}[basepicture]`);
  const pipes = (project.layers ?? []).filter((layer): layer is VideoLayer => layer.kind === 'video' && layer.start < frames);
  let picture = '[basepicture]';
  for (const [i, layer] of pipes.entries()) {
    const source = assets.get(layer.assetId)!;
    const seek = Math.floor(layer.inFrame / FPS);
    const useAlpha = source.alpha && (!layer.blend || layer.blend === 'normal');
    const index = useAlpha ? input(alphaPath(source), seek, true, 'libvpx-vp9') : input(sourcePath(source), seek);
    const span = Math.min(frames, layer.end) - layer.start;
    const { x, y, scale, rotation, opacity } = layer.transform;
    const w = Math.max(2, Math.round(width * (layer.fullFrame ? 1 : .36) * scale / 2) * 2);
    const h = Math.max(2, Math.round(height * (layer.fullFrame ? 1 : .46) * scale / 2) * 2);
    const offset = layer.inFrame - seek * FPS;
    if (layer.blend && layer.blend !== 'normal') {
      graph.push(`[${index}:v]${[
        ...(source.native ? ['fps=30'] : []), `trim=start_frame=${offset}:end_frame=${offset + span}`,
        'setpts=PTS-STARTPTS', 'fps=30', `scale=${width}:${height}:force_original_aspect_ratio=increase:force_divisible_by=2`,
        `crop=${width}:${height}`, 'setsar=1', 'format=yuv420p', `tpad=start=${layer.start}`,
      ].join(',')}[pip${i}]`);
      graph.push(`${picture}[pip${i}]blend=all_mode=${layer.blend}:all_opacity=${opacity}:repeatlast=0:enable='gte(t,${seconds(layer.start)})*lt(t,${seconds(layer.start + span)})'[composite${i}]`);
      picture = `[composite${i}]`;
      continue;
    }
    graph.push(`[${index}:v]${[
      ...(source.native && !useAlpha ? ['fps=30'] : []),
      `trim=start_frame=${offset}:end_frame=${offset + span}`, `setpts=PTS-STARTPTS+${seconds(layer.start)}/TB`,
      `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2`, 'format=rgba',
      `colorchannelmixer=aa=${opacity}`,
      ...(rotation ? [`rotate=${rotation}*PI/180:ow=rotw(${rotation}*PI/180):oh=roth(${rotation}*PI/180):c=none`] : []),
    ].join(',')}[pip${i}]`);
    graph.push(`${picture}[pip${i}]overlay=x='(W-w)/2+W*(${x}/100)':y='(H-h)/2+H*(${y}/100)':eof_action=pass:repeatlast=0[composite${i}]`);
    picture = `[composite${i}]`;
  }
  graph.push(`${picture}null[picture]`);
  const sounds = (project.layers ?? []).filter((layer): layer is AudioLayer => layer.kind === 'audio' && layer.start < frames);
  for (const [i, layer] of sounds.entries()) {
    const audio = input(sourcePath(assets.get(layer.assetId)!));
    const end = layer.inFrame + Math.min(layer.end, frames) - layer.start;
    graph.push(`[${audio}:a]${[
      `atrim=start_sample=${layer.inFrame * 1600}:end_sample=${end * 1600}`, 'asetpts=PTS-STARTPTS',
      ...(layer.denoise ? ['highpass=f=85', 'afftdn=nf=-30'] : []), `volume=${layer.volume}`,
      `adelay=${layer.start * 1600}S:all=1`,
    ].join(',')}[sound${i}]`);
  }
  const mixes = sounds.map((_, index) => `[sound${index}]`);
  if (project.transitionSound) {
    for (const [i, item] of items.entries()) {
      if (!i || !item.clip.options?.transition || item.clip.options.transition === 'cut') continue;
      graph.push(`anoisesrc=color=pink:r=48000:d=0.24:a=0.115,highpass=f=380,lowpass=f=4800,afade=t=in:d=0.072,afade=t=out:st=0.09:d=0.15,aformat=channel_layouts=stereo,adelay=${Math.max(0, item.start - 2) * 1600}S:all=1[whoosh${i}]`);
      mixes.push(`[whoosh${i}]`);
    }
  }
  if (mixes.length) {
    graph.push(`[dialogue]${mixes.join('')}amix=inputs=${mixes.length + 1}:duration=first:normalize=0,alimiter=limit=0.95:latency=1[mix]`);
  } else {
    graph.push('[dialogue]anull[mix]');
  }
  const output = join(folder, 'base.mp4');
  await ffmpeg([...inputs, '-filter_complex', graph.join(';'), '-map', '[picture]', '-map', '[mix]', '-r', String(FPS), ...encoding, output], folder);
  return output;
}

async function graphics(overlay: OverlayProps, assets: Map<string, Asset>, folder: string, width: number, height: number,
  start: number, end: number, segment = 0) {
  const props = {
    ...overlay,
    cues: overlay.cues.filter((cue) => cue.start < end && cue.end > start).map((cue) => ({
      ...cue, start: cue.start - start, end: cue.end - start,
      words: cue.words?.map((word) => ({ ...word, start: word.start - start, end: word.end - start })),
    })),
    layers: overlay.layers.filter((layer) => layer.start < end && layer.end > start).map((layer) => ({
      ...layer, start: layer.start - start, end: layer.end - start,
      keys: layer.keys?.map((key) => ({ ...key, frame: key.frame - start })),
    })),
  };
  if (!props.cues.length && !props.layers.length) return null;
  const frames = end - start;

  const imageSources: Record<string, string> = {};
  let imageBytes = 0;
  for (const layer of props.layers) {
    if (layer.kind !== 'image') continue;
    const key = layer.mask === 'chroma' ? `${layer.assetId}-chroma` : layer.assetId;
    if (!imageSources[key]) {
      let file = sourcePath(assets.get(layer.assetId)!);
      if (layer.mask === 'chroma') {
        const target = join(folder, `${key}.png`);
        await ffmpeg(['-i', file, '-vf', 'format=rgba,colorkey=0x00ff00:0.25:0.14', '-frames:v', '1', '-threads', '1', '-update', '1', target]);
        file = target;
      }
      const bytes = await readFile(/*turbopackIgnore: true*/ file);
      imageBytes += bytes.length;
      if (imageBytes > 25_000_000) throw new Error('Use fewer or smaller image overlays per export.');
      imageSources[key] = `data:image/png;base64,${bytes.toString('base64')}`;
    }
    layer.assetId = key;
  }
  const fontSources: Record<string, string> = {};
  const fontIds = [...new Set([
    props.captionFontId, ...props.layers.map((layer) => layer.kind === 'text' ? layer.fontId : undefined),
  ].filter((id): id is string => Boolean(id)))];
  for (const id of fontIds) {
    const font = assets.get(id);
    if (!font) continue;
    const data = await readFile(sourcePath(font));
    imageBytes += data.length;
    if (imageBytes > 25_000_000) throw new Error('Use fewer or smaller custom fonts and images per export.');
    fontSources[id] = `data:font/${font.extension};base64,${data.toString('base64')}`;
  }
  const config = join(folder, `graphics-${segment}.json`);
  const output = join(folder, `graphics-${segment}.webm`);
  await writeFile(config, JSON.stringify({ ...props, imageSources, fontSources, frames, width, height }));
  try {
    await runTool(process.execPath, [resolve('scripts/render-overlay.cjs'), config, output], 12 * 60 * 60_000);
  } catch (error) {
    console.error('Remotion graphics render failed:', (error as { stderr?: string }).stderr?.slice(-1800));
    throw new Error('Remotion could not render the graphics. Check the Chromium installation and font assets.');
  }
  return output;
}

export async function renderTimeline({ project, assets, total }: {
  project: Project; assets: Map<string, Asset>; total: number;
}, folder: string, options: ExportOptions) {
  const frames = options.format === 'gif' ? Math.min(total, 30 * FPS) : total;
  const [width, height] = renderSize(project.ratio ?? '16:9', options.resolution, options.format);
  // Long caption tracks stream through libass instead of rendering an entire film as PNGs in Chromium.
  const long = frames > 180 * FPS && options.format !== 'transparent';
  const props = overlayProps(project);
  const longCaptions = long && props.cues.length > 0;
  if (options.format === 'transparent') {
    const overlay = await graphics(props, assets, folder, width, height, 0, frames);
    if (!overlay) throw new Error('Add a title, image or captions to export a transparent graphics layer.');
    return overlay;
  }

  const graphicsSegments: { start: number; file: string }[] = [];
  const overlay = longCaptions ? { ...props, cues: [] } : props;
  const windows: { start: number; end: number }[] = [];
  const spans = [...overlay.layers, ...overlay.cues].filter((item) => item.start < frames).sort((a, b) => a.start - b.start);
  for (const span of spans) {
    const end = Math.min(span.end, frames);
    const previous = windows.at(-1);
    if (previous && span.start - previous.end < (long ? FPS : 5 * FPS)) previous.end = Math.max(previous.end, end);
    else windows.push({ start: span.start, end });
  }
  for (const [index, window] of windows.entries()) {
    const file = await graphics(overlay, assets, folder, width, height, window.start, window.end, index);
    if (file) graphicsSegments.push({ start: window.start, file });
  }
  const base = await baseVideo(project, assets, folder, frames, width, height);
  if (!graphicsSegments.length && !longCaptions && options.format === 'mp4') return base;
  const output = join(folder, `edit.${outputTypes[options.format].extension}`);
  const args = ['-i', base, ...graphicsSegments.flatMap(({ file }) => ['-c:v', 'libvpx', '-i', file])];
  let source = '[0:v]';
  const filters: string[] = [];
  for (const [index, item] of graphicsSegments.entries()) {
    filters.push(`[${index + 1}:v]setpts=PTS+${seconds(item.start)}/TB[graphics${index}]`,
      `${source}[graphics${index}]overlay=eof_action=pass:repeatlast=0:format=auto[merged${index}]`);
    source = `[merged${index}]`;
  }
  if (longCaptions) {
    const path = join(folder, 'captions.ass');
    const fontFolder = join(folder, 'caption-fonts');
    await mkdir(fontFolder);
    for (const name of ['NotoSansSinhala-Regular.ttf', 'NotoSansSinhala-Bold.ttf']) {
      await copyFile(resolve('public/fonts', name), join(fontFolder, name));
    }
    const font = props.captionFontId ? assets.get(props.captionFontId) : undefined;
    if (font) await copyFile(sourcePath(font), join(fontFolder, `selected.${font.extension}`));
    await writeFile(path, captionAss(props.cues, props.style, width, height, font?.fontFamily));
    filters.push(`${source}ass=captions.ass:fontsdir=caption-fonts[captioned]`);
    source = '[captioned]';
  }
  if (options.format === 'gif') {
    filters.push(`${source}fps=15,split[ga][gb]`, '[ga]palettegen=stats_mode=diff[p]', '[gb][p]paletteuse[gif]');
    await ffmpeg([...args, '-filter_complex', filters.join(';'), '-map', '[gif]', '-loop', '0', output], folder);
    return output;
  }
  if (filters.length) args.push('-filter_complex', filters.join(';'));
  args.push('-map', filters.length ? source : '0:v:0', '-map', '0:a:0');
  if (options.format === 'webm') {
    args.push('-c:v', 'libvpx-vp9', '-crf', '31', '-b:v', '0', '-deadline', 'good', '-cpu-used', '4', '-threads', '2', '-pix_fmt', 'yuv420p', '-c:a', 'libopus');
  } else {
    args.push(...encoding);
  }
  await ffmpeg([...args, output], folder);
  return output;
}
