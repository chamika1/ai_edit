import { ExternalLink } from 'lucide-react';

const sources = [
  { name: 'LUTs', items: [
    ['IWLTBAP free LUT pack', 'https://luts.iwltbap.com/free/LUTs_Color_Grading_Pack_(Free)_by_IWLTBAP.zip'],
    ['FreshLUTs', 'https://freshluts.com/luts'],
    ['Lutify.me free samples', 'https://lutify.me/free-luts/'],
    ['slaycamera LUT repository', 'https://github.com/slaycamera/luts'],
    ['Lumix V-log LUTs', 'https://github.com/changyun233/Lumix-V-log-LUTs'],
    ['Fujifilm camera profiles', 'https://github.com/abpy/FujifilmCameraProfiles'],
  ] },
  { name: 'Overlays and sound', items: [
    ['IWLTBAP film grain', 'https://luts.iwltbap.com/free/4K_Film_Grain_(Free)_by_IWLTBAP.zip'],
    ['Mixkit stock video', 'https://mixkit.co/free-stock-video/'],
    ['Mixkit sound effects', 'https://mixkit.co/free-sound-effects/'],
    ['ActionVFX free collection', 'https://www.actionvfx.com/collections/free-vfx'],
    ['FootageCrate', 'https://footagecrate.com/'],
    ['Pexels video', 'https://www.pexels.com/videos/'],
    ['Pixabay video', 'https://pixabay.com/videos/'],
    ['Videvo', 'https://www.videvo.net/'],
  ] },
  { name: 'Fonts', items: [
    ['Google Fonts', 'https://fonts.google.com/'],
    ['Fontshare', 'https://www.fontshare.com/fonts'],
    ['Bunny Fonts', 'https://fonts.bunny.net/'],
    ['Font Squirrel', 'https://www.fontsquirrel.com/'],
    ['Font Library', 'https://fontlibrary.org/'],
    ['The League of Moveable Type', 'https://www.theleagueofmoveabletype.com/'],
  ] },
  { name: 'Templates for other editors', items: [
    ['Mixkit Premiere Pro transitions', 'https://mixkit.co/free-premiere-pro-templates/transitions/'],
    ['Mixkit After Effects templates', 'https://mixkit.co/free-after-effects-templates/'],
    ['Mixkit DaVinci Resolve templates', 'https://mixkit.co/free-davinci-resolve-templates/'],
    ['Velosofy', 'https://www.velosofy.com/'],
    ['Motion Array free assets', 'https://motionarray.com/free/'],
    ['Envato Elements free files', 'https://elements.envato.com/free-files'],
  ] },
] as const;

export function AssetSources() {
  return <details className="asset-sources">
    <summary>Asset sources</summary>
    <p>Extract ZIP downloads before importing supported files.</p>
    {sources.map(({ name, items }) => <details key={name}>
      <summary>{name}</summary>
      <ul>{items.map(([label, url]) => <li key={url}>
        <a href={url} target="_blank" rel="noreferrer">{label}<ExternalLink size={12} aria-hidden="true" /></a>
      </li>)}</ul>
    </details>)}
  </details>;
}
