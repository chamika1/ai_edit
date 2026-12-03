import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sourcePath } from './assets.server';
import { geminiTranscribe, geminiTranscribeModel } from './gemini-transcribe.server';
import { googleSinhala, googleSpeechReady } from './google-speech.server';
import { assetPath } from './media.server';
import { type Asset, FPS } from './project';
import { clipBounds, groupWords, type Transcript } from './studio';
import { runPython } from './tools.server';

export const languages = /^[a-z]{2,3}$/;
export const speechEngines = ['auto', 'google', 'gemini', 'whisper'] as const;
export type SpeechEngine = typeof speechEngines[number];

export async function transcribeFile(file: string, frames: number, language: string, hint: string): Promise<Transcript> {
  let stdout: string;
  try {
    ({ stdout } = await runPython('transcribe.py', [
      file, language, process.env.WHISPER_MODEL || 'small', hint,
    ], 12 * 60 * 60_000));
  } catch {
    throw new Error('Whisper could not transcribe this file. Check that the Python worker and Whisper model are installed.');
  }
  const result = JSON.parse(stdout) as { language: string; words: { text: string; start: number; end: number }[] };
  const words = result.words.filter((word) => word.text && Number.isFinite(word.start) && Number.isFinite(word.end))
    .map((word) => {
      const start = clipBounds(Math.round(word.start * FPS), 0, frames - 1);
      const end = clipBounds(Math.round(word.end * FPS), start + 1, frames);
      return { text: word.text.slice(0, 120), start, end };
    }).sort((a, b) => a.start - b.start);
  return { language: result.language, provider: 'whisper', cues: groupWords(words) };
}

export async function transcribeAsset(asset: Asset, language: string, hint: string, preference: SpeechEngine = 'auto'): Promise<Transcript> {
  if (asset.kind && asset.kind !== 'video' && asset.kind !== 'audio') throw new Error('Select a video or audio asset.');
  const provider = preference !== 'auto' ? preference : language === 'si' && googleSpeechReady() ? 'google'
    : language === 'si' && process.env.GEMINI_API_KEY ? 'gemini' : 'whisper';
  if (provider === 'google' && language !== 'si') throw new Error('Use code si for the Google Sinhala model, or use Whisper.');
  const model = provider === 'google' ? [process.env.GOOGLE_STT_MODEL ?? 'chirp_2', process.env.GOOGLE_STT_REGION ?? 'asia-southeast1']
    : provider === 'gemini' ? [geminiTranscribeModel, 'windowed-1'] : [process.env.WHISPER_MODEL ?? 'small', 'windowed-3'];
  const hash = createHash('sha256').update(JSON.stringify([provider, model, language, hint])).digest('hex');
  const file = join(assetPath(asset.id), `transcript-${hash}.json`);
  const cached = await readFile(file, 'utf8').catch(() => null);
  if (cached) {
    try { return JSON.parse(cached); } catch { /* Replace incomplete cache entries. */ }
  }
  const transcript = provider === 'google' ? await googleSinhala(sourcePath(asset), asset.frames, hint)
    : provider === 'gemini' ? await geminiTranscribe(sourcePath(asset), asset.frames, language)
    : await transcribeFile(sourcePath(asset), asset.frames, language, hint);
  await writeFile(file, JSON.stringify(transcript));
  return transcript;
}
