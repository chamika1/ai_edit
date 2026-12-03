# AI Edit Studio

Desktop-first video editor with a browser preview. Edit a timeline by hand, generate editable Sinhala subtitles, or create a vertical reel from long footage. Claude plans changes in a draft, Remotion renders text and graphics, and FFmpeg handles the media.

## Run the desktop app

Install Node.js 24, Python 3.11–3.13, and FFmpeg with `ffprobe` on your path. On Linux the MediaPipe features also need the system OpenGL ES and EGL libraries, such as `libgles2` and `libegl1` on Debian. Then run:

```sh
npm ci
npm run worker:setup
npm run build
npm run desktop
```

**File → Provider settings** installs the local components you select inside the app data directory. Choose video links, offline Whisper captions, face tracking, or all components. Gemini and Google Cloud captions use their respective credentials and FFmpeg. Restart the app after adding local components. Whisper and MediaPipe download their public model weights on first use. For stronger offline Sinhala transcription, choose `large-v3` in settings if your machine has enough RAM and time. A Hugging Face write token is unnecessary.

`npm run desktop:dist` packages Windows NSIS, macOS DMG, or Linux AppImage on its respective OS. The [desktop build workflow](.github/workflows/desktop-build.yml) packages each OS and uploads artifacts to the GitHub Actions run. The app uses the installed FFmpeg and Python worker, so packaging the desktop shell does not install those tools. The GitHub artifacts are unsigned developer builds.

Run `npm run dev` for the browser version. The ordinary browser upload is limited to 200 MB. The desktop picker accepts a local path and does not apply the upload size cap.

## Interface

The Electron and browser editors share shadcn/ui components, Radix keyboard and focus primitives, Animate UI inspector tabs, and Motion feedback for drafts and job status. The playhead and video remain independent of panel animations. The editor follows the system reduced-motion preference.

## Workflows

- **Timeline.** Import video, audio or an image. The primary video track supports trim, split, drag reorder and ripple delete. Add picture-in-picture B-roll, audio, images, text and color adjustment layers. Drag a layer to position it with snapping near video cut points. Animate title and image transform properties with position, scale, rotation and opacity keyframes.
- **Captions.** Open the Captions tab. Choose Google Speech-to-Text for Sinhala, Gemini 3.5 Transcribe with the existing Gemini key, or local Whisper. For `si`, Automatic selects the first configured provider in this order: Google Cloud Speech, Gemini, then Whisper. Gemini auto-detects speech and reads word timestamps from its response. Google does not list Sinhala among the supported Gemini Transcribe locales. For a source where Gemini misses Sinhala, select Google Cloud Speech or Whisper. Generate for one source clip or all sources. Captions are source-timed, so trims and rearrangements update their timeline positions. Choose Bold Outline, Karaoke, Word Pop or Soft Box, and export SRT or burn captions into the video.
- **Sinhala and English.** DeepSeek can automatically polish Sinhala captions after transcription. The polish instructions distinguish spoken Sinhala from English terms using nearby captions, with no vocabulary list to fill in. Line timing is preserved. When a correction keeps the same word count, the original word timestamps are preserved. Otherwise animated word timing is estimated within the existing cue. In **Singlish keyboard** mode, type a word and press Space or Tab. For example, `mama video ekak hadanawa` becomes `මම video එකක් හදනවා`. Prefix an unfamiliar English word with a backslash to keep it in Latin script. Review the editable Unicode output for names and less common phonetic spellings.
- **Create.** Add titles, lower thirds, overlays, and adjustment layers. Gemini TTS turns a script into a voiceover audio layer. Nano Banana generates original artwork for an overlay, footer graphic, or B-roll. The text for a footer remains editable when entered as a title layer.
- **Agent.** Quick Edit, Auto-edit and Review use Claude when configured. It can read timelines, transcripts and sampled source frames; apply validated timeline tools; use imported and bundled resources; search Wikimedia Commons for additional reusable stock; and generate artwork or voiceover when requested. Render the draft to see the actual cuts and effects, then Accept or Discard. Accept is one undoable revision. Silence and filler cut tools also run without Claude.
- **Golden line.** Save a style rule under Agent. It follows each agent edit and can guide the Smart Reels hook. Analyze up to five reference clips using shot lengths, samples, and speech pacing. Reference link downloads use yt-dlp only when enabled. Samples are used for style analysis.
- **Smart Reels.** Choose a media asset or an authorized YouTube or Facebook public link. Enter a target of 5–180 seconds. The editor ranks spoken moments, builds an editable 9:16 reel draft, and applies a caption preset, transitions, color and audio cleanup, and a generated whoosh at cut points where a transition is active. Claude can select the opening hook when enabled. Targets are approximate where keeping a whole spoken moment reads better. Some public links are blocked by the platform; importing an authorized local copy uses the same reel pipeline.
- **Effects.** Track faces with MediaPipe and apply feathered blur or pixelation, optionally to a selected track. Preview privacy effects with **Render preview**. Subject segmentation can blur the background or replace it with black. Auto-reframe crops to the output aspect ratio and can follow a selected face track. Voice cleanup and beat-based splitting use the local media worker.
- **Export.** Choose YouTube 16:9, Square 1:1, Facebook Feed 4:5 or Reels 9:16. Export settings show exact dimensions, including 1080 × 1350 and 1440 × 1800 for 4:5. Fit keeps the whole image. Fill crops it to the canvas. The desktop app opens Save As before rendering and remembers the folder. Choose **Change folder** in Export settings to set the default. GIF exports the first 30 seconds at 15 fps. Transparent WebM exports a reusable alpha-channel graphics overlay. Higher resolutions upscale 720p proxies. Compatible long H.264/AAC sources are rewrapped and retained without a proxy transcode.

## Imported looks, overlays, and fonts

Import individual `.cube` and `.3dl` files into Media. Apply a look to the selected clip or pick the LUT on a timed Effects layer. Use **Render preview** to inspect the custom grade before exporting.

Add an overlay video as B-roll and choose Normal, Screen, Overlay, or Multiply. Non-normal video blends fill the canvas. Adjust opacity to control intensity. For a lightweight effect, add the Film Grain preset without importing a grain clip.

Import `.ttf` or `.otf` files and select them for captions or titles. Missing Sinhala glyphs use the bundled Noto Sans Sinhala fallback. See **Create → Asset sources** for LUTs from IWLTBAP, FreshLUTs and Lutify.me, overlays from Mixkit, ActionVFX and Motion Array, and the font catalogs. Check the license for each download. Extract ZIPs before import. Use **Create → Browse templates** for editable AI Edit titles, lower thirds and reel presets. Premiere Pro, After Effects and DaVinci Resolve project links open the relevant catalogs. To use a vendor animation in AI Edit, render it in its original editor as a ProRes file with alpha or an alpha WebM. Import the result and add it as B-roll. The Normal blend preserves its transparency and places it on the full output canvas by default.

The agent can select five CC BY 4.0 LUTs by [slay — slaycamera.com](https://www.slaycamera.com/), the bundled Google Fonts Sinhala typeface, or an editable studio template. It can also use project imports, including files from the other catalogs. For additional image, video or audio material, it can search Wikimedia Commons using a short stock query and import supported Public Domain, CC0 or CC BY results. Review the selected source and download credits in the draft or under **Export settings → Asset credits**. Keep the credits with your publication where required. The slay license is included in `public/editor-library/SLAY-LICENSE.txt`.

## Providers and local processing

Set keys in desktop **Provider settings**, which stores them using OS-backed encryption where available. You can also set these environment variables before starting the server.

| Variable | Used for |
| --- | --- |
| `GOOGLE_STT_PROJECT` and `GOOGLE_APPLICATION_CREDENTIALS` | Google Speech-to-Text v2 for Sinhala. Enable the Cloud Speech-to-Text API on the project and use Application Default Credentials with access to the recognizer. Defaults to `chirp_2`, `si-LK`, and Singapore (`asia-southeast1`). Override `GOOGLE_STT_MODEL` and `GOOGLE_STT_REGION` if needed. |
| `DEEPSEEK_API_KEY` | Mixed-script caption polish. Override the default model with `DEEPSEEK_MODEL`. |
| `ANTHROPIC_API_KEY` | Claude agent, quote selection, caption translation, and reference style extraction. Override the model with `CLAUDE_MODEL`. |
| `GEMINI_API_KEY` | Gemini 3.5 Transcribe for subtitles, Gemini 3.8 Flash TTS for voiceover, and Nano Banana 2.1 for artwork. Model overrides are `GEMINI_TTS_MODEL` and `GEMINI_IMAGE_MODEL`. |
| `WHISPER_MODEL` and `EDITOR_PYTHON` | Local Whisper model (default `small`) and optional Python executable path. |
| `YT_DLP`, `ENABLE_REFERENCE_DOWNLOADS` | Optional yt-dlp path and opt-in for browser link downloads. Link support is enabled in the desktop app. |
| `CHROMIUM_EXECUTABLE` | Optional Chromium executable for Remotion. Otherwise Remotion uses system Chromium when found or obtains its own compatible browser. |

The native app binds its worker to loopback. Browser projects autosave to IndexedDB. The native app saves the project document and media in its application data directory. Whisper windows long audio and keeps only one PCM window in memory. Google windows requests to fit the recognition limits. Jobs run in the local worker, and browser downloads stream completed exports from disk. The app and worker must stay running during a job. Projects are single-user and local.

Remotion renders captions and graphics from shared React components. For long-form caption burn-in, FFmpeg uses a styled ASS track to avoid drawing a film's worth of transparent frames in Chromium. On long projects, Remotion only renders spans containing a title or image layer. We reviewed HyperFrames' seekable HTML/GSAP renderer and CLI. The current graphics library uses Remotion because the same React components run in the app and renderer.

## Verification and research

- Run `npm run check` and `npm run build`.
- The public-domain [Wikitongues Sinhala sample](https://commons.wikimedia.org/wiki/File:Manuga_speaking_Sinhala.webm) can be used to check import, transcription, caption shaping, face tracks, and a reel export.
- Editing references include [OpenCut Classic](https://github.com/opencut-app/opencut-classic), [LosslessCut](https://github.com/mifi/lossless-cut), [Kdenlive](https://github.com/KDE/kdenlive), [Shotcut](https://github.com/mltframework/shotcut), [Olive](https://github.com/olive-editor/olive), [Remotion](https://www.remotion.dev/docs/), and [HyperFrames](https://github.com/heygen-com/hyperframes).
- Sinhala references include [SinCap Studio](https://apps.apple.com/lk/app/sincap-studio/id6810916970), [SinSub](https://sinsub.digizopack.com/), [Capz.lk](https://capz.lk/), [WipeClip](https://www.wipeclip.co/sinhala-subtitles), [Kapily](https://kapily.com/), [Randidu's subtitle generator](https://github.com/Randidu/ai-subtitle-generator), and [SinhaSpeech](https://huggingface.co/datasets/SinhaSpeech/SinhaSpeech).
