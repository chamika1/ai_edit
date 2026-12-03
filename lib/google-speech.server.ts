import { audioWindows } from './audio-windows.server';
import { GoogleAuth } from 'google-auth-library';
import { FPS } from './project';
import { clipBounds, groupWords, type Transcript, type Word } from './studio';
import { providerError } from './tools.server';

const scopes = ['https://www.googleapis.com/auth/cloud-platform'];
const auth = new GoogleAuth({ scopes });

export function googleSpeechReady() { return Boolean(process.env.GOOGLE_STT_PROJECT || process.env.GOOGLE_CLOUD_PROJECT); }

function offset(value: string | undefined) {
  const seconds = Number(String(value ?? '').replace(/s$/, ''));
  return Number.isFinite(seconds) ? seconds : 0;
}

export async function googleSinhala(file: string, frames: number, hint: string): Promise<Transcript> {
  const project = process.env.GOOGLE_STT_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  const region = process.env.GOOGLE_STT_REGION || 'asia-southeast1';
  if (!project || !/^[a-z0-9-]+$/i.test(project) || !/^[a-z0-9-]+$/.test(region)) {
    throw new Error('Configure the Google Cloud project and credentials before using Google Speech-to-Text.');
  }
  const client = await auth.getClient().catch(() => { throw new Error('Google Speech-to-Text could not load Application Default Credentials.'); });
  const host = region === 'global' ? 'speech.googleapis.com' : `${region}-speech.googleapis.com`;
  const url = `https://${host}/v2/projects/${project}/locations/${region}/recognizers/_:recognize`;
  const words: Word[] = [];
  const phrases = hint.split(/[,\n]/).map((value) => value.trim()).filter(Boolean).slice(0, 25);
  for await (const { data, start: first, left, right } of audioWindows(file, 48)) {
    const token = (await client.getAccessToken()).token;
    if (!token) throw new Error('Google Speech-to-Text could not obtain an OAuth token.');
    const response = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(60_000),
      headers: {
        Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
        'x-goog-user-project': project!,
      },
      body: JSON.stringify({
        config: {
          model: process.env.GOOGLE_STT_MODEL || 'chirp_2',
          languageCodes: ['si-LK'],
          explicitDecodingConfig: { encoding: 'LINEAR16', sampleRateHertz: 16000, audioChannelCount: 1 },
          features: { enableAutomaticPunctuation: true, enableWordTimeOffsets: true },
          ...(phrases.length ? { adaptation: { phraseSets: [{ inlinePhraseSet: {
            phrases: phrases.map((value) => ({ value, boost: 5 })),
          } }] } } : {}),
        },
        content: data.toString('base64'),
      }),
    });
    if (!response.ok) throw providerError(response, 'Google Speech-to-Text');
    const result = await response.json() as {
      results?: { alternatives?: { words?: { word?: string; startOffset?: string; endOffset?: string }[] }[] }[];
    };
    for (const section of result.results ?? []) {
      for (const word of section.alternatives?.[0]?.words ?? []) {
        if (!word.word?.trim()) continue;
        const startTime = first + offset(word.startOffset);
        const endTime = first + offset(word.endOffset);
        const center = (startTime + endTime) / 2;
        if (!Number.isFinite(center) || center < left || center >= right || endTime <= startTime) continue;
        const start = clipBounds(Math.round(startTime * FPS), 0, frames - 1);
        const end = clipBounds(Math.round(endTime * FPS), start + 1, frames);
        words.push({ text: word.word.trim().slice(0, 120), start, end });
      }
    }
  }
  return { language: 'si-LK', provider: 'google', cues: groupWords(words.sort((a, b) => a.start - b.start)) };
}
