import { type Cue, type CaptionStyle } from './studio';
import { FPS } from './project';

function assTime(frame: number) {
  const ms = Math.round(frame * 100 / FPS);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${Math.floor(ms / 360000)}:${pad(Math.floor(ms / 6000) % 60)}:${pad(Math.floor(ms / 100) % 60)}.${pad(ms % 100)}`;
}

function safeText(text: string) {
  return text.replace(/[\\{}]/g, (value) => ({ '\\': '＼', '{': '｛', '}': '｝' })[value]!).replace(/\r?\n/g, '\\N');
}

export function captionAss(cues: Cue[], style: CaptionStyle, width: number, height: number, font = 'Noto Sans Sinhala') {
  const size = Math.round(height * .052);
  const margin = Math.round(height * .09);
  const outline = Math.max(1, Math.round(height * .0055));
  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Caption,${font},${size},&H00FFFFFF,&H004DE6FF,&H00181414,&H33242115,-1,0,0,0,100,100,0,0,${style === 'boxed' ? 3 : 1},${outline},3,2,30,30,${margin},1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text`;
  function line(start: number, end: number, content: string) {
    return `Dialogue: 0,${assTime(start)},${assTime(end)},Caption,,0,0,0,,${content}`;
  }
  const events = cues.flatMap((cue) => {
    const words = cue.words ?? [];
    if (style === 'pop' && words.length) {
      return words.map((word) => line(word.start, word.end, `{\\c&H4DE6FF&\\fscx120\\fscy120\\t(0,160,\\fscx100\\fscy100)}${safeText(word.text)}`));
    }
    if (style === 'karaoke' && words.length) {
      const times = [...new Set([cue.start, cue.end, ...words.flatMap(({ start, end }) => [start, end])])].sort((a, b) => a - b);
      return times.slice(0, -1).map((start, index) => line(start, times[index + 1],
        words.map((word) => word.start <= start && start < word.end ? `{\\c&H4DE6FF&}${safeText(word.text)}{\\c}` : safeText(word.text)).join(' ')));
    }
    return line(cue.start, cue.end, safeText(cue.text));
  });
  return [header, ...events].join('\n');
}
