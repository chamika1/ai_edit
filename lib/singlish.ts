const common: Record<string, string> = {
  ada: 'අද', adha: 'අද', api: 'අපි', athara: 'අතර', ayubowan: 'ආයුබෝවන්',
  eeka: 'ඒක', eka: 'එක', ekak: 'එකක්', ekata: 'එකට', eke: 'එකේ', ekka: 'එක්ක', ehemama: 'එහෙමම', ehema: 'එහෙම',
  enawa: 'එනවා', dan: 'දැන්', den: 'දැන්', dennna: 'දෙන්න', denna: 'දෙන්න',
  ganna: 'ගන්න', hadana: 'හදන', hadanna: 'හදන්න', hadanawa: 'හදනවා', harida: 'හරිද', hari: 'හරි',
  karana: 'කරන', karanna: 'කරන්න', karanawa: 'කරනවා', krnna: 'කරන්න', kohomada: 'කොහොමද',
  lassana: 'ලස්සන', langa: 'ළඟ', mama: 'මම', mata: 'මට', meka: 'මේක', mehe: 'මෙහේ', me: 'මේ',
  nane: 'නෑනේ', na: 'නෑ', nae: 'නෑ', ne: 'නේ', naha: 'නැහැ', nathi: 'නැති', nathuwa: 'නැතුව',
  one: 'ඕනේ', ona: 'ඕන', oni: 'ඕනේ', oyata: 'ඔයාට', oyaa: 'ඔයා', oya: 'ඔයා',
  puluwan: 'පුළුවන්', pluwn: 'පුළුවන්', sinhala: 'සිංහල', sihala: 'සිංහල', sthuthi: 'ස්තුතියි',
  thawa: 'තව', tiyenne: 'තියෙන්නේ', tiyenawa: 'තියෙනවා', thiyenawa: 'තියෙනවා', wenna: 'වෙන්න',
  widiyata: 'විදිහට', wedi: 'වැඩි', wada: 'වැඩ', yanawa: 'යනවා',
};

export const defaultEnglish = [
  'AI', 'audio', 'caption', 'captions', 'clip', 'Claude', 'code', 'cut', 'DeepSeek', 'draft', 'edit', 'editor',
  'effect', 'effects', 'English', 'export', 'Facebook', 'feature', 'file', 'font', 'footer', 'Gemini', 'Google',
  'image', 'import', 'Instagram', 'keyframe', 'link', 'media', 'model', 'music', 'preview', 'project',
  'reel', 'reels', 'sound', 'style', 'subtitle', 'subtitles', 'text', 'TikTok', 'timeline', 'track',
  'transition', 'upload', 'video', 'voice', 'voiceover', 'Whisper', 'YouTube',
];

const vowels: Record<string, [string, string]> = {
  a: ['අ', ''], aa: ['ආ', 'ා'], ae: ['ඇ', 'ැ'], aae: ['ඈ', 'ෑ'],
  i: ['ඉ', 'ි'], ii: ['ඊ', 'ී'], ee: ['ඊ', 'ී'], u: ['උ', 'ු'], uu: ['ඌ', 'ූ'],
  e: ['එ', 'ෙ'], ei: ['ඓ', 'ෛ'], eey: ['ඒ', 'ේ'], o: ['ඔ', 'ො'], oo: ['ඕ', 'ෝ'], au: ['ඖ', 'ෞ'],
};

const consonants: Record<string, string> = {
  chh: 'ඡ', ch: 'ච', sh: 'ශ', zh: 'ෂ', th: 'ත', dh: 'ද', kh: 'ඛ', gh: 'ඝ', ph: 'ඵ', bh: 'භ',
  ng: 'ං', ny: 'ඤ', nn: 'ණ', ll: 'ළ', g: 'ග', k: 'ක', j: 'ජ', t: 'ට', d: 'ඩ', n: 'න',
  p: 'ප', f: 'ෆ', b: 'බ', m: 'ම', y: 'ය', r: 'ර', l: 'ල', v: 'ව', w: 'ව', s: 'ස', h: 'හ',
};

const allVowels = Object.keys(vowels).sort((a, b) => b.length - a.length);
const allConsonants = Object.keys(consonants).sort((a, b) => b.length - a.length);

export function englishWords(custom: string) {
  return [...new Set([...defaultEnglish, ...custom.split(/[\s,]+/).map((word) => word.trim()).filter(Boolean)])].slice(0, 180);
}

export function singlishToSinhala(value: string, custom = '') {
  const keep = new Set(englishWords(custom).map((word) => word.toLowerCase()));
  return value.replace(/\\[A-Za-z][A-Za-z0-9_'-]*|[A-Za-z][A-Za-z0-9_'-]*/g, (original) => {
    if (original.startsWith('\\')) return original.slice(1);
    const word = original.toLowerCase();
    if (keep.has(word) || /[0-9_'\-]/.test(original) || /[a-z][A-Z]|^[A-Z]{2,}$/.test(original)) return original;
    if (common[word]) return common[word];
    let index = 0;
    let result = '';
    while (index < word.length) {
      const consonant = allConsonants.find((key) => word.startsWith(key, index)
        && !((key === 'nn' || key === 'll') && index > 0));
      if (consonant) {
        index += consonant.length;
        if (consonant === 'ng') { result += 'ං'; continue; }
        const vowel = allVowels.find((key) => word.startsWith(key, index));
        result += consonants[consonant] + (vowel ? vowels[vowel][1] : '්');
        index += vowel?.length ?? 0;
      } else {
        const vowel = allVowels.find((key) => word.startsWith(key, index));
        if (!vowel) return original;
        result += vowels[vowel][0];
        index += vowel.length;
      }
    }
    return result.normalize('NFC');
  });
}
