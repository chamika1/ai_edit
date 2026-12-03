import type { Asset } from './project';

const slay = {
  author: 'slay',
  source: 'https://github.com/slaycamera/luts',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
};
const looks = [
  ['Amber', 'golden hour, outdoor warmth, travel, sunset', 'slay-01-amber.cube'],
  ['Fade', 'soft contrast, matte blacks, muted film, vintage', 'slay-02-fade.cube'],
  ['Neon', 'night city, cyan shadows, magenta lights', 'slay-03-neon.cube'],
  ['Film', 'cinematic, teal shadows, warm skin, deep contrast', 'slay-04-film.cube'],
  ['Portrait', 'soft highlights, flattering skin, natural interviews', 'slay-05-portrait.cube'],
];

export const editorLibrary = [
  ...looks.map(([name, description, file], index) => ({
    asset: { id: `aa278b94-72df-492f-8747-69e51e07270${index}`, name: `slay ${name}.cube`, kind: 'lut', frames: 0,
      extension: 'cube', attribution: slay } satisfies Asset,
    description,
    path: ['editor-library', file],
  })),
  {
    asset: {
      id: 'aa278b94-72df-492f-8747-69e51e072705', name: 'Noto Sans Sinhala Bold.ttf', kind: 'font', frames: 0,
      extension: 'ttf', fontFamily: 'Noto Sans Sinhala',
      attribution: { author: 'Noto project', source: 'https://fonts.google.com/noto/specimen/Noto+Sans+Sinhala',
        license: 'SIL OFL 1.1', licenseUrl: 'https://openfontlicense.org/open-font-license-official-text/' },
    } satisfies Asset,
    description: 'Bold Google Fonts typeface for Sinhala subtitles, lower thirds and titles.',
    path: ['fonts', 'NotoSansSinhala-Bold.ttf'],
  },
];

export const libraryItem = (id: string) => editorLibrary.find(({ asset }) => asset.id === id);
