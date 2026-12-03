# AI Edit Studio

Browser-based video editing MVP for the AI Edit project. Import local footage, trim and split it, preview the edited sequence, and export a 720p MP4.

## Run locally

Install Node.js 20.9+ and FFmpeg with `ffprobe`, `libx264`, and the AAC encoder. Both binaries should be on your path.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Use `npm run check` for TypeScript and `npm run build` for the production build.

## Edit a project

1. Import a video from the Media panel or drop it onto the editor. The first import goes directly onto the timeline. Use the plus button next to an asset to reuse it.
2. Select a clip and enter its source in and out times in the Inspector. Apply Trim updates the timeline. Use the ruler to scrub, and Split to cut at the playhead.
3. Use Earlier and Later to reorder clips. Delete removes a clip and closes the gap. Undo and redo restore timeline revisions during the session.
4. Use Export MP4 to download the edited sequence with audio.

The MVP uses one sequential video track with embedded audio. It accepts files up to 200 MB and timelines up to 50 clips or 10 minutes. Space toggles playback, the arrow keys step one frame, S splits, and Delete removes the selected clip when focus is outside a form control.

## Architecture

- The Next.js editor and export route share a versioned project document. It stores asset IDs and half-open source ranges in 30 fps frames, with timeline positions derived from clip order. Edit operations in `lib/project.ts` can be reused by future agent tools.
- On import, FFmpeg normalizes media to a 1280×720 H.264/AAC editor source. Browser preview uses this source. FFmpeg export consumes the same frame ranges and matching audio sample ranges. The original upload is discarded after conversion.
- The project document autosaves in browser local storage. Media lives on the Node server in `.media/` or the directory configured through `MEDIA_DIR`. Keep that folder to reopen a project. This is a single-user prototype. For multi-user deployment, add authentication, per-project authorization, media expiry and storage quotas.

## References

| Project | What informed AI Edit |
| --- | --- |
| [OpenCut Classic](https://github.com/opencut-app/opencut-classic) | A browser editor with distinct media, preview, and timeline surfaces. The current [OpenCut rewrite](https://github.com/OpenCut-app/OpenCut) also lists a headless editing API and agent integration in its roadmap. |
| [LosslessCut](https://github.com/mifi/lossless-cut) | Explicit source ranges and a segment-based export workflow. AI Edit re-encodes to a consistent format to cut on exact frames across different sources. |
| [Kdenlive](https://github.com/KDE/kdenlive) and [Shotcut](https://github.com/mltframework/shotcut) | Separate timeline operations from media processing. Their editors use MLT. AI Edit sends the project timeline to FFmpeg. |
| [Olive](https://github.com/olive-editor/olive) and [Remotion](https://github.com/remotion-dev/remotion) | References for later compositing and reusable motion templates. |

## Sinhala captions research

- [SinCap Studio](https://sincap.cc/) and its [App Store listing](https://apps.apple.com/lk/app/sincap-studio/id6810916970) demonstrate word-level timing, animated styles and style changes on individual lines.
- [SinSub](https://sinsub.digizopack.com/) shows live preview, editable caption timing, karaoke and short-form presets, and Sinhala–English text that preserves spoken English words. [Capz.lk](https://capz.lk/) focuses on preview, styling, and burned-in captions for social video. [Kapily](https://kapily.com/) is another reference for animated presets and subtitle export.
- [WipeClip](https://www.wipeclip.co/sinhala-subtitles), built by [Codeplay Studios in Sri Lanka](https://www.wipeclip.co/terms), supports a vocabulary hint for names, words-per-caption controls, and presets including Karaoke and Word by Word. [FrameFlow](https://worksuitecloud.com/products/frameflow/) is a reference for integrating Sinhala, Tamil, and English captioning inside a timeline editor.
- [Randidu's subtitle generator](https://github.com/Randidu/ai-subtitle-generator) is a code reference for generating English and Sinhala SRT. [SinhaSpeech](https://huggingface.co/datasets/SinhaSpeech/SinhaSpeech) and [whisper-based-sinhala-asr](https://github.com/isurulucky/whisper-based-sinhala-asr) provide Sinhala-focused transcription experiments to evaluate alongside Whisper large-v3.

For the captions milestone, store editable Unicode text and word timings in the project document. Start with bold outline, karaoke, and pop presets, and use the same bundled Sinhala Unicode font and line breaks in preview and export. Test Sinhala–English speech, names, colloquial spellings, and conjuncts on representative clips before choosing the transcription model. Caption generation, styled caption export, and the Claude editing agent are future milestones.
