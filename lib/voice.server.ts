import { writeFile } from 'node:fs/promises';
import { saveAsset } from './assets.server';
import { providerError } from './tools.server';

export const voices = ['Kore', 'Puck', 'Charon', 'Aoede', 'Zephyr', 'Leda', 'Orus'] as const;

function pcmToWave(pcm: Buffer, rate: number) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export async function generateVoice(text: string, voice: string, direction: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('Gemini voiceover requires GEMINI_API_KEY on the server.');
  if (!(voices as readonly string[]).includes(voice)) throw new Error('Choose a Gemini voice.');
  const model = process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts';
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      model, store: false,
      input: [{ type: 'user_input', content: [{
        type: 'text', text, annotations: [{ type: 'speech_metadata', style: direction || 'Natural and clear. Preserve the written language and code-switching.' }],
      }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice }] },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw providerError(response, 'Gemini TTS');
  const data = await response.json() as {
    steps?: { type: string; content?: { type: string; data?: string; mime_type?: string }[] }[];
  };
  const encoded = data.steps?.filter(({ type }) => type === 'model_output').flatMap(({ content }) => content ?? [])
    .findLast(({ type, data }) => type === 'audio' && data);
  if (!encoded?.data || encoded.data.length > 25_000_000) throw new Error('Gemini did not return usable audio.');
  const audio = Buffer.from(encoded.data, 'base64');
  const meta = encoded.mime_type ?? '';
  const rate = Number(/rate=(\d+)/.exec(meta)?.[1] ?? 24000);
  if (!Number.isInteger(rate) || rate < 8000 || rate > 48000 || !audio.length) throw new Error('Gemini returned invalid audio.');
  const wave = audio.toString('ascii', 0, 4) === 'RIFF' ? audio : pcmToWave(audio, rate);
  return saveAsset(`Voiceover · ${voice}`, (file) => writeFile(file, wave), 'audio');
}
