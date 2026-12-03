import { googleSpeechReady } from '@/lib/google-speech.server';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return Response.json({
    desktopAuthorized: Boolean(process.env.DESKTOP_IMPORT_TOKEN && request.headers.get('x-desktop-token') === process.env.DESKTOP_IMPORT_TOKEN),
    deepseek: Boolean(process.env.DEEPSEEK_API_KEY),
    googleStt: googleSpeechReady(),
    claude: Boolean(process.env.ANTHROPIC_API_KEY),
    gemini: Boolean(process.env.GEMINI_API_KEY),
    references: process.env.ENABLE_REFERENCE_DOWNLOADS === '1',
  });
}
