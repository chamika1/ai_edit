import { audioWindows, pcmWave } from './audio-windows.server';
import { FPS } from './project';
import { clipBounds, groupWords, type Transcript, type Word } from './studio';
import { providerError } from './tools.server';

export const geminiTranscribeModel = 'gemini-3.5-transcribe';

type Annotation = { type?: string; text?: string; start_offset?: string; end_offset?: string };
type Interaction = {
  status?: string;
  steps?: { type?: string; content?: { type?: string; text?: string; annotations?: Annotation[] }[] }[];
};

function offset(value?: string) {
  return value && /^\d+(?:\.\d+)?s$/.test(value) ? Number(value.slice(0, -1)) : NaN;
}

export async function geminiTranscribe(file: string, frames: number, language: string): Promise<Transcript> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Configure your Gemini API key before using Gemini 3.5 Transcribe.');
  const words: Word[] = [];
  let sinhala = false;
  for await (const { data, start, left, right } of audioWindows(file, 90)) {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model: geminiTranscribeModel, store: false,
        input: [{ type: 'audio', mime_type: 'audio/wav', data: pcmWave(data).toString('base64') }],
        generation_config: { transcription_config: {
          mode: { type: 'verbatim', timestamp_granularities: ['word'] },
        } },
      }),
    });
    if (!response.ok) throw providerError(response, 'Gemini 3.5 Transcribe');
    const result = await response.json() as Interaction;
    if (result.status !== 'completed') throw new Error('Gemini 3.5 Transcribe did not finish an audio segment.');
    const output = (result.steps ?? []).filter((step) => step.type === 'model_output').flatMap((step) => step.content ?? []);
    const timed = output.flatMap((content) => content.annotations ?? []).filter((word) => word.type === 'word_info' &&
      word.text?.trim() && offset(word.end_offset) > offset(word.start_offset));
    if (!timed.length && output.some((content) => content.type === 'text' && content.text?.trim())) {
      throw new Error('Gemini returned speech without usable word timestamps.');
    }
    for (const word of timed) {
      const from = start + offset(word.start_offset);
      const to = start + offset(word.end_offset);
      const center = (from + to) / 2;
      if (center < left || center >= right) continue;
      const first = clipBounds(Math.round(from * FPS), 0, frames - 1);
      const text = word.text!.trim().slice(0, 120);
      sinhala ||= /\p{Script=Sinhala}/u.test(text);
      words.push({ text, start: first, end: clipBounds(Math.round(to * FPS), first + 1, frames) });
    }
  }
  return { language: sinhala ? 'si' : language === 'si' ? 'auto' : language, provider: 'gemini', cues: groupWords(words.sort((a, b) => a.start - b.start)) };
}
