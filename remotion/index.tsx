import { useEffect, useState } from 'react';
import { loadStudioFont } from '../lib/studio-fonts';
import { Composition, continueRender, delayRender, registerRoot, staticFile, useCurrentFrame } from 'remotion';
import { type OverlayProps, OverlayFrame } from '../lib/visuals';

type Props = Record<string, unknown> & OverlayProps & { width: number; height: number; frames: number; fontSources?: Record<string, string> };
const handle = delayRender('Loading Sinhala typography');
const fonts = [
  new FontFace('Studio Sinhala', `url("${staticFile('fonts/NotoSansSinhala-Regular.ttf')}")`, { weight: '400' }),
  new FontFace('Studio Sinhala', `url("${staticFile('fonts/NotoSansSinhala-Bold.ttf')}")`, { weight: '700 900' }),
];
void Promise.all(fonts.map(async (font) => document.fonts.add(await font.load())))
  .finally(() => continueRender(handle));

function Graphics(props: Props) {
  const [fontHandle] = useState(() => props.fontSources ? delayRender('Loading project fonts') : null);
  useEffect(() => {
    if (fontHandle === null) return;
    void Promise.all(Object.entries(props.fontSources ?? {}).map(([id, source]) => loadStudioFont(id, source)))
      .finally(() => continueRender(fontHandle));
  }, [props.fontSources, fontHandle]);
  return <OverlayFrame {...props} frame={useCurrentFrame()} />;
}

function Root() {
  return <Composition
    id="EditorGraphics" component={Graphics} height={720} width={1280} fps={30} durationInFrames={30}
    defaultProps={{ cues: [], layers: [], style: 'outline', width: 1280, height: 720, frames: 30 } as Props}
    calculateMetadata={({ props }) => ({ width: props.width, height: props.height, durationInFrames: props.frames })}
  />;
}

registerRoot(Root);
