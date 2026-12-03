import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Asset, FPS, MAX_FRAMES } from './project';
import { assetPath, ffmpeg, mediaRoot, normalize, probe } from './media.server';

export async function saveAsset(name: string, writeSource: (file: string) => Promise<unknown>, requested: Asset['kind'] = 'video', localSource?: string) {
  await mediaRoot();
  const id = randomUUID();
  const folder = assetPath(id);
  await mkdir(folder, { mode: 0o700 });
  const source = localSource ?? join(folder, 'upload');
  try {
    if (!localSource) await writeSource(source);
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
    if (kind === 'video') {
      const video = join(folder, 'video.mp4');
      native = duration > 30 * 60 && picture?.codec_name === 'h264'
        && ['yuv420p', 'yuvj420p'].includes(picture.pix_fmt ?? '') && sound?.codec_name === 'aac';
      if (native) {
        await ffmpeg(['-protocol_whitelist', 'file', '-i', source, '-map', '0:v:0', '-map', '0:a:0',
          '-c', 'copy', '-movflags', '+faststart', video]);
        const nativeDuration = Number((await probe(video)).streams?.find(({ codec_type }) => codec_type === 'video')?.duration);
        if (nativeDuration > 0) frames = Math.round(nativeDuration * FPS);
      } else {
        await normalize(source, video, Boolean(sound), duration > 30 * 60);
        const normalized = await probe(video);
        frames = Number(normalized.streams?.find(({ codec_type }) => codec_type === 'video')?.nb_frames);
      }
      await ffmpeg(['-i', video, '-frames:v', '1', '-vf', 'scale=320:180', join(folder, 'poster.jpg')]);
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
    const asset: Asset = { id, name, frames, kind, ...(native ? { native: true, width: picture?.width, height: picture?.height } : {}) };
    if (!localSource) await rm(source);
    await writeFile(join(folder, 'asset.json'), JSON.stringify(asset));
    return asset;
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

export function sourcePath(asset: Asset) {
  return join(assetPath(asset.id), asset.kind === 'audio' ? 'audio.m4a' : asset.kind === 'image' ? 'image.png' : 'video.mp4');
}
