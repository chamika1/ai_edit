import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { saveAsset } from './assets.server';
import { mediaRoot } from './media.server';
import { runTool } from './tools.server';

export function mediaLink(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Use an HTTPS YouTube or Facebook video link.');
  const host = url.hostname;
  const youtubeHosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com'];
  if (host === 'youtu.be' || youtubeHosts.includes(host)) {
    const id = host === 'youtu.be' ? url.pathname.split('/')[1] : url.pathname === '/watch'
      ? url.searchParams.get('v') : /^\/(shorts|live)\/([\w-]{11})\/?$/.exec(url.pathname)?.[2];
    if (!id || !/^[\w-]{11}$/.test(id)) throw new Error('The link must point to a single YouTube video.');
    return { url: `https://www.youtube.com/watch?v=${id}`, extractors: 'youtube', platform: 'YouTube' };
  }
  if (['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch'].includes(host)) {
    const numeric = url.searchParams.get('v');
    if (url.pathname.startsWith('/watch') && numeric && /^\d+$/.test(numeric)) {
      return { url: `https://www.facebook.com/watch/?v=${numeric}`, extractors: 'facebook', platform: 'Facebook' };
    }
    const reel = /^\/reel\/(\d+)\/?$/.exec(url.pathname);
    const video = /^\/(?:[\w.-]+\/)?videos\/(\d+)\/?$/.exec(url.pathname);
    if (reel || video) {
      return { url: `https://www.facebook.com/${reel ? 'reel/' : 'watch/?v='}${(reel ?? video)![1]}`, extractors: 'facebook', platform: 'Facebook' };
    }
    if (host === 'fb.watch' && /^\/[\w-]{4,48}\/?$/.test(url.pathname)) {
      return { url: `https://fb.watch${url.pathname}`, extractors: 'facebook', platform: 'Facebook' };
    }
    const shared = /^\/share\/(r|v)\/([\w-]{4,48})\/?$/.exec(url.pathname);
    if (shared) {
      return { url: `https://www.facebook.com/share/${shared[1]}/${shared[2]}/`, extractors: 'facebook', platform: 'Facebook' };
    }
  }
  throw new Error('Use a public YouTube or Facebook video link.');
}

export async function importLink(value: string) {
  if (process.env.ENABLE_REFERENCE_DOWNLOADS !== '1') throw new Error('Online video import is enabled in the desktop app.');
  const link = mediaLink(value);
  const folder = await mkdtemp(join(await mediaRoot(), 'online-'));
  try {
    try {
      await runTool(process.env.YT_DLP || 'yt-dlp', [
        '--ignore-config', '--no-cookies', '--no-playlist', '--no-cache-dir', '--socket-timeout', '25',
        '--retries', '2', '--no-overwrites', '--use-extractors', link.extractors,
        '-f', 'bv*[height<=1080]+ba/b[height<=1080]/b', '--merge-output-format', 'mp4',
        '-o', join(folder, 'source.%(ext)s'), '--', link.url,
      ], 4 * 60 * 60_000);
    } catch {
      throw new Error(`${link.platform} did not provide a downloadable video. Use a permitted local copy if the platform blocks access.`);
    }
    const file = (await readdir(folder)).find((name) => /^source\.(mp4|mov|webm|mkv|flv)$/.test(name));
    if (!file) throw new Error('No usable video was downloaded.');
    return saveAsset(`${link.platform} video`, async () => undefined, 'video', join(folder, file));
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
