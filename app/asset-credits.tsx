'use client';

import type { Project } from '@/lib/project';
import { download } from './studio-controls';
import { Button } from '@/components/ui/button';

export function AssetCredits({ project }: { project: Project }) {
  const ids = new Set([project.captionsEnabled === false ? undefined : project.captionFontId]);
  for (const clip of project.tracks[0].clips) ids.add(clip.options?.lutId);
  for (const layer of project.layers ?? []) {
    if ('assetId' in layer) ids.add(layer.assetId);
    if (layer.kind === 'text') ids.add(layer.fontId);
    if (layer.kind === 'adjustment') ids.add(layer.lutId);
  }
  const credits = project.assets.flatMap(({ id, name, attribution }) =>
    ids.has(id) && attribution && /^https:\/\//.test(attribution.source) ? [{ id, name, ...attribution }] : []);
  if (!credits.length) return null;
  const lines = credits.map(({ name, author, license, licenseUrl, source }) =>
    `${name}${author ? ` by ${author}` : ''} — ${license}\nSource: ${source}\nLicense: ${licenseUrl}\nUsed in an edited video.`);
  return <details className="asset-credits">
    <summary>Asset credits ({credits.length})</summary>
    <ul>{credits.map(({ id, name, author, license, source }) => <li key={id}>
      <a href={source} target="_blank" rel="noreferrer">{name}</a> {author && `· ${author}`} · {license}
    </li>)}</ul>
    <Button variant="outline" size="sm" onClick={() => download(new Blob([lines.join('\n\n') + '\n'], { type: 'text/plain' }), 'ai-edit-asset-credits.txt')}>
      Download credits
    </Button>
  </details>;
}
