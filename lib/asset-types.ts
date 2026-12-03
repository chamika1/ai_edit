import type { Asset } from './project';

export function mediaKind(name: string, mime = ''): NonNullable<Asset['kind']> {
  const suffix = name.toLowerCase().split('.').at(-1) ?? '';
  if (suffix === 'cube' || suffix === '3dl') return 'lut';
  if (suffix === 'ttf' || suffix === 'otf') return 'font';
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(suffix)) return 'image';
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(suffix)) return 'audio';
  return 'video';
}
