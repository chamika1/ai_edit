const { existsSync } = require('node:fs');
const { readFile, rm } = require('node:fs/promises');
const { resolve } = require('node:path');
const { bundle } = require('@remotion/bundler');
const { renderMedia, selectComposition } = require('@remotion/renderer');

async function main() {
  const [propsFile, outputLocation] = process.argv.slice(2);
  const inputProps = JSON.parse(await readFile(propsFile, 'utf8'));
  const browserExecutable = process.env.CHROMIUM_EXECUTABLE ||
    (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const serveUrl = await bundle({ entryPoint: resolve('remotion/index.tsx'), onProgress: () => undefined });
  try {
    const composition = await selectComposition({ serveUrl, id: 'EditorGraphics', inputProps, browserExecutable });
    await renderMedia({
      serveUrl, composition, inputProps, outputLocation, browserExecutable, muted: true,
      codec: 'vp8', pixelFormat: 'yuva420p', imageFormat: 'png', concurrency: 2, crf: 18, logLevel: 'error',
      ffmpegOverride: ({ args, type }) => {
        if (type !== 'pre-stitcher') return args;
        return [...args.slice(0, -1), '-deadline', 'realtime', '-cpu-used', '6', '-threads', '2', args.at(-1)];
      },
    });
  } finally {
    await rm(serveUrl, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
