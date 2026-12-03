import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { type Asset, FPS, MAX_FRAMES } from './project';
import { libraryItem } from './editor-library';
import { readFontFamily } from './fonts.server';
import { assetPath, ffmpeg, mediaRoot, normalize, probe } from './media.server';

export async function saveAsset(name: string, writeSource: (file: string) => Promise<unknown>, requested: Asset['kind'] = 'video', localSource?: string, attribution?: Asset['attribution']) {
  await mediaRoot();
  const id = randomUUID();
  const folder = assetPath(id);
  await mkdir(folder, { mode: 0o700 });
  const source = localSource ?? join(folder, 'upload');
  try {
    if (!localSource) await writeSource(source);
    if (requested === 'lut' || requested === 'font') {
      const format = extname(name).toLowerCase().slice(1);
      if (!['cube', '3dl', 'ttf', 'otf'].includes(format) || ((format === 'cube' || format === '3dl') !== (requested === 'lut'))) {
        throw new Error('Use a .cube, .3dl, .ttf or .otf file.');
      }
      const bytes = (await stat(/* turbopackIgnore: true */ source)).size;
      if (bytes < 10 || bytes > 16_777_216) throw new Error('Use a valid LUT or font under 16 MB.');
      const dataFile = `asset.${format}`;
      const target = join(folder, dataFile);
      const asset: Asset = { id, name, frames: 0, kind: requested, extension: format as Asset['extension'] };
      if (requested === 'font') asset.fontFamily = readFontFamily(await readFile(/* turbopackIgnore: true */ source));
      await copyFile(source, target);
      if (requested === 'lut') {
        await ffmpeg(['-f', 'lavfi', '-i', 'color=c=gray:s=16x16:d=0.04', '-vf', `lut3d=file=${dataFile}`, '-frames:v', '1', '-f', 'null', '-'], folder);
      }
      if (!localSource) await rm(source);
      await writeFile(join(folder, 'asset.json'), JSON.stringify(asset));
      return asset;
    }
    const data = await probe(source);
    const picture = data.streams?.find(({ codec_type }) => codec_type === 'video');
    const sound = data.streams?.find(({ codec_type }) => codec_type === 'audio');
    const kind = requested === 'video' && !picture && sound ? 'audio' : requested;
    const duration = Math.max(Number(data.format?.duration) || 0, Number(picture?.duration) || 0, Number(sound?.duration) || 0);
    if ((kind === 'image' && !picture) || (kind === 'video' && !picture) || (kind === 'audio' && !sound)
      || (kind !== 'image' && (duration <= 0 || duration > MAX_FRAMES / FPS))) {
      throw new Error('Choose readable media with a valid duration.');
    }

    let frames = Math.round(duration * FPS);
    let native = false;
    let alpha = false;
    let size: Pick<Asset, 'width' | 'height'> = {};
    if (kind === 'video') {
      const video = join(folder, 'video.mp4');
      const marked = Object.entries(picture?.tags ?? {}).some(([key, value]) => key.toLowerCase() === 'alpha_mode' && value === '1');
      alpha = marked || /^(yuva|gbrap|rgba|bgra|argb|abgr)/.test(picture?.pix_fmt ?? '');
      native = duration > 30 * 60 && picture?.codec_name === 'h264'
        && ['yuv420p', 'yuvj420p'].includes(picture.pix_fmt ?? '') && sound?.codec_name === 'aac';
      if (native) {
        await ffmpeg(['-protocol_whitelist', 'file', '-i', source, '-map', '0:v:0', '-map', '0:a:0',
          '-c', 'copy', '-movflags', '+faststart', video]);
        const nativeDuration = Number((await probe(video)).streams?.find(({ codec_type }) => codec_type === 'video')?.duration);
        if (nativeDuration > 0) frames = Math.round(nativeDuration * FPS);
        size = { width: picture?.width, height: picture?.height };
      } else {
        await normalize(source, video, Boolean(sound), duration > 30 * 60);
        const normalized = (await probe(video)).streams?.find(({ codec_type }) => codec_type === 'video');
        frames = Number(normalized?.nb_frames);
        size = { width: normalized?.width, height: normalized?.height };
      }
      await ffmpeg(['-i', video, '-frames:v', '1', '-vf', 'scale=320:180:force_original_aspect_ratio=decrease:force_divisible_by=2', join(folder, 'poster.jpg')]);
      if (alpha) {
        const decode = marked && picture?.codec_name === 'vp9' ? ['-c:v', 'libvpx-vp9'] :
          marked && picture?.codec_name === 'vp8' ? ['-c:v', 'libvpx'] : [];
        await ffmpeg([
          '-protocol_whitelist', 'file', ...decode, '-threads', '2', '-i', source, '-map', '0:v:0', '-an', '-sn',
          '-vf', `fps=${FPS},format=yuva420p,scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1`,
          '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-crf', '24', '-b:v', '0',
          '-deadline', 'realtime', '-cpu-used', '6', '-threads', '2', '-auto-alt-ref', '0', join(folder, 'alpha.webm'),
        ]);
      }
    } else if (kind === 'image') {
      await ffmpeg(['-protocol_whitelist', 'file', '-i', source, '-map', '0:v:0', '-vf',
        "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease", '-frames:v', '1', '-threads', '1',
        '-update', '1', join(folder, 'image.png')]);
      frames = 0;
    } else {
      const audio = join(folder, 'audio.m4a');
      await ffmpeg(['-protocol_whitelist', 'file', '-i', source, '-vn', '-map', '0:a:0',
        '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', audio]);
      frames = Math.round(Number((await probe(audio)).format?.duration) * FPS);
    }
    if (!Number.isSafeInteger(frames) || frames < (kind === 'image' ? 0 : 1) || frames > MAX_FRAMES) {
      throw new Error('Media has an invalid duration.');
    }
    const asset: Asset = { id, name, frames, kind, attribution, ...size, ...(native ? { native: true } : {}), ...(alpha ? { alpha: true } : {}) };
    if (!localSource) await rm(source);
    await writeFile(join(folder, 'asset.json'), JSON.stringify(asset));
    return asset;
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

export function alphaPath(asset: Asset) { return join(assetPath(asset.id), 'alpha.webm'); }

export function sourcePath(asset: Asset) {
  const item = libraryItem(asset.id);
  if (item) return resolve('public', ...item.path);
  if ((asset.kind === 'lut' || asset.kind === 'font') && asset.extension && ['cube', '3dl', 'ttf', 'otf'].includes(asset.extension)) {
    return join(assetPath(asset.id), `asset.${asset.extension}`);
  }
  return join(assetPath(asset.id), asset.kind === 'audio' ? 'audio.m4a' : asset.kind === 'image' ? 'image.png' : 'video.mp4');
}
