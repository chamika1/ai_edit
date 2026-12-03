import { writeFile } from 'node:fs/promises';
import { saveAsset } from './assets.server';
import { providerError } from './tools.server';

export async function generateImage(prompt: string, ratio: string) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Nano Banana requires GEMINI_API_KEY on the server.');
  if (!['1:1', '16:9', '9:16'].includes(ratio)) throw new Error('Invalid artwork aspect ratio.');
  const model = process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-2.1';
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, input: prompt, store: false, response_format: { type: 'image', aspect_ratio: ratio, image_size: '1K' },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw providerError(response, 'Nano Banana');
  const data = await response.json() as {
    steps?: { type: string; content?: { type: string; data?: string; mime_type?: string; thought?: boolean }[] }[];
  };
  const image = data.steps?.filter(({ type }) => type === 'model_output').flatMap(({ content }) => content ?? [])
    .findLast(({ type, data, thought }) => type === 'image' && data && !thought);
  if (!image?.data || image.data.length > 15_000_000) throw new Error('Nano Banana did not return a usable image.');
  return saveAsset('Generated artwork', (file) => writeFile(file, Buffer.from(image.data!, 'base64')), 'image');
}
