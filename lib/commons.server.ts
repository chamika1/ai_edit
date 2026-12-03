import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import { saveAsset } from './assets.server';
import type { Asset } from './project';

export const commonsKinds = ['image', 'video', 'audio'] as const;
export type CommonsKind = typeof commonsKinds[number];
const mediaTypes = { image: 'bitmap', video: 'video', audio: 'audio' };
const maxBytes = 100 * 1024 * 1024;
const userAgent = 'AI Edit Studio (https://github.com/chamika1/ai_edit)';
type MediaInfo = { url: string; size: number; mime: string; extmetadata?: Record<string, { value: string }> };
type Page = { title: string; pageid: number; index?: number; imageinfo?: MediaInfo[] };
export type CommonsAsset = { id: string; name: string; kind: CommonsKind; url: string; attribution: NonNullable<Asset['attribution']> };

function clean(value = '') {
  return value.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&(?:nbsp|#160);/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
}

export async function searchCommons(query: string, kind: CommonsKind): Promise<CommonsAsset[]> {
  const terms = query.replace(/[^\p{L}\p{M}\p{N} -]/gu, ' ').trim().slice(0, 120);
  if (!terms) throw new Error('Enter a subject to search Wikimedia Commons.');
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.search = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrnamespace: '6', gsrlimit: '25',
    gsrsearch: `filetype:${mediaTypes[kind]} ${terms}`, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata',
    iiextmetadatafilter: 'LicenseShortName|Artist|Restrictions|Attribution',
  }).toString();
  const response = await fetch(url, { headers: { 'User-Agent': userAgent }, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error('Wikimedia Commons could not complete this search.');
  const result = await response.json() as { query?: { pages?: Page[] }; error?: object };
  if (result.error) throw new Error('Wikimedia Commons could not complete this search.');
  return (result.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((page) => {
    const info = page.imageinfo?.[0];
    if (!page.pageid || !page.title?.startsWith('File:') || !info?.size || info.size > maxBytes ||
      !/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\//.test(info.url)) return [];
    const accepted = kind === 'image' ? /^image\/(jpeg|png|webp)$/ :
      kind === 'video' ? /^video\/(webm|ogg|mp4)$/ : /^(audio\/[\w.+-]+|application\/ogg)$/;
    if (!accepted.test(info.mime)) return [];
    const metadata = info.extmetadata;
    const license = metadata?.LicenseShortName?.value ?? '';
    const author = clean(metadata?.Attribution?.value || metadata?.Artist?.value);
    const ccBy = /^CC BY (2\.0|2\.5|3\.0|4\.0)$/.exec(license);
    const licenseUrl = ccBy ? `https://creativecommons.org/licenses/by/${ccBy[1]}/`
      : /^CC0(?: 1\.0)?$/.test(license) ? 'https://creativecommons.org/publicdomain/zero/1.0/'
      : license === 'Public domain' ? 'https://creativecommons.org/publicdomain/mark/1.0/' : '';
    if (!licenseUrl || (ccBy && !author) || clean(metadata?.Restrictions?.value)) return [];
    return [{
      id: String(page.pageid), name: page.title.slice(5, 205), kind, url: info.url,
      attribution: { author, license, licenseUrl, source: `https://commons.wikimedia.org/?curid=${page.pageid}` },
    }];
  }).slice(0, 8);
}

export async function importCommons(item: CommonsAsset) {
  return saveAsset(item.name, async (file) => {
    const response = await fetch(item.url, { headers: { 'User-Agent': userAgent }, redirect: 'error', signal: AbortSignal.timeout(90_000) });
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) {
      throw new Error('Wikimedia Commons could not deliver the selected file.');
    }
    const stream = Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>);
    await pipeline(stream, async function* (chunks) {
      let bytes = 0;
      for await (const chunk of chunks) {
        bytes += chunk.length;
        if (bytes > maxBytes) throw new Error('The selected stock asset is over 100 MB.');
        yield chunk;
      }
    }, createWriteStream(file, { mode: 0o600 }));
  }, item.kind, undefined, item.attribution);
}
