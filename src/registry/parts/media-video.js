// Registry entries for the "media-video" group. See ../index.js and docs/adding-tools.md.
import {
  Shrink, Scaling, RotateCw, VolumeX, AudioLines, RefreshCw, ScanSearch, FileVideoCamera, Images, LayoutGrid, ImagePlay,
  Camera, Scissors, Crop, MonitorPlay, Webcam, Gauge,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const convertSpecs = () => import('../../specs/media/media-video-convert.js')
const inspectSpecs = () => import('../../specs/media/media-video-inspect.js')
const frameSpecs = () => import('../../specs/media/media-video-frames.js')

// Bespoke components (a player, a crop box or a recorder).
const screenshotTool = () => import('../../tools/media/media-video/VideoScreenshotTool.jsx')
const trimTool = () => import('../../tools/media/media-video/TrimVideoTool.jsx')
const cropTool = () => import('../../tools/media/media-video/CropVideoTool.jsx')
const screenRecorderTool = () => import('../../tools/media/media-video/ScreenRecorderTool.jsx')
const webcamRecorderTool = () => import('../../tools/media/media-video/WebcamRecorderTool.jsx')

export default [
  // ── With a player ─────────────────────────────────────────────────────────
  {
    id: 'trim-video', name: 'Trim Video', icon: Scissors, kind: 'file',
    desc: 'Cut the start and end off a video: fast without re-encoding, or exact to the frame',
    keywords: ['video trimmer', 'cut video', 'video cutter', 'shorten video', 'clip video', 'trim mp4', 'cut part of a video'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Drag the two handles or type the start and end, and play the part you keep to check it.',
        'Choose Fast or Exact, press Trim video and download the result.',
      ],
      features: ['Fast trim without re-encoding', 'Frame-exact option', 'Keeps the original format', 'Nothing is uploaded'],
    },
    load: trimTool,
  },
  {
    id: 'crop-video', name: 'Crop Video', icon: Crop, kind: 'file',
    desc: 'Cut away the edges of a video, freely or to a shape such as 9:16, 1:1 or 16:9',
    keywords: ['video cropper', 'crop mp4', 'change video aspect ratio', 'video to 9:16', 'square video', 'remove black bars', 'crop video for instagram'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Drag the box over the picture, or pick a shape such as 9:16 or 1:1 and fine-tune the numbers.',
        'Press Crop video and download the result when the progress bar is full.',
      ],
      features: ['Drag or type the crop area', 'Shapes for Stories, Reels and posts', 'Sound kept as it is', 'Nothing is uploaded'],
    },
    load: cropTool,
  },
  {
    id: 'video-screenshot', name: 'Video Screenshot', icon: Camera, kind: 'file',
    desc: 'Pause a video on any frame and save it as a full-size PNG, JPEG or WebP image',
    keywords: ['screenshot from video', 'video frame capture', 'save frame from video', 'video still', 'grab a frame', 'capture image from video', 'video snapshot'],
    guide: {
      steps: [
        'Drop a video in the box above, or click to choose it.',
        'Play or scrub to the moment you want, and use the frame buttons to land on the exact frame.',
        'Press Capture this frame, then download the image, or all of them as a ZIP.',
      ],
      features: ['Full-resolution frames', 'Frame-by-frame stepping', 'PNG, JPEG or WebP', 'Nothing is uploaded'],
    },
    load: screenshotTool,
  },

  // ── Recorders ─────────────────────────────────────────────────────────────
  {
    id: 'screen-recorder', name: 'Screen Recorder', icon: MonitorPlay, kind: 'live',
    desc: 'Record your screen, a window or a browser tab, with its sound and your microphone',
    keywords: ['record screen', 'screen capture video', 'screencast', 'record browser tab', 'screen recording with audio', 'record desktop'],
    guide: {
      steps: [
        'Choose whether to record the tab’s sound and your microphone.',
        'Press Start recording and pick the screen, window or tab in the window your browser shows.',
        'Press Stop and save (or Stop sharing in the browser), then download the video.',
      ],
      features: ['Screen, window or tab', 'Tab sound and microphone', 'Pause and resume', 'Nothing is uploaded'],
    },
    load: screenRecorderTool,
  },
  {
    id: 'webcam-recorder', name: 'Webcam Recorder', icon: Webcam, kind: 'live',
    desc: 'Record video with sound from your webcam and save it as MP4 or WebM',
    keywords: ['record webcam', 'webcam video', 'camera recorder', 'record video from camera', 'video message', 'online webcam recorder'],
    guide: {
      steps: [
        'Press Start camera and allow the camera and microphone when your browser asks.',
        'Pick the camera and resolution, then press Start recording.',
        'Press Stop and save, check the preview and download the video.',
      ],
      features: ['Camera and microphone', 'Pause and resume', 'MP4 or WebM', 'Nothing is uploaded'],
    },
    load: webcamRecorderTool,
  },

  // ── Frames and GIFs ───────────────────────────────────────────────────────
  {
    id: 'video-frame-extractor', name: 'Video Frame Extractor', icon: Images, kind: 'file',
    desc: 'Save frames from a video as PNG, JPEG or WebP images: every few seconds, at set times or every frame',
    keywords: ['extract frames from video', 'video to images', 'video to png', 'video to jpg', 'frame grabber', 'save video frames', 'video stills', 'video to image sequence'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Choose which frames you want: one every few seconds, a number spread evenly, times you type, or every frame of a short part.',
        'Press Extract frames, then save single images or all of them as a ZIP.',
      ],
      features: ['Exact frames, decoded by your browser', 'PNG, JPEG or WebP', 'Files named by their time', 'Nothing is uploaded'],
    },
    load: bindSpec('file', frameSpecs, 'videoFrameExtractor'),
  },
  {
    id: 'video-thumbnail-generator', name: 'Video Thumbnail Generator', icon: LayoutGrid, kind: 'file',
    desc: 'Make thumbnails from across a video, and a contact sheet that shows it at a glance',
    keywords: ['video thumbnails', 'video contact sheet', 'thumbnail grid', 'video storyboard', 'video preview image', 'screenshots grid', 'video scenes overview'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Choose how many thumbnails to take, their width, and whether you want a contact sheet, separate images or both.',
        'Press Make thumbnails and download the sheet, single thumbnails or everything as a ZIP.',
      ],
      features: ['Evenly spread through the video', 'Contact sheet with times and file details', 'JPEG or PNG', 'Nothing is uploaded'],
    },
    load: bindSpec('file', frameSpecs, 'videoThumbnails'),
  },
  {
    id: 'video-to-gif', name: 'Video to GIF', icon: ImagePlay, kind: 'file',
    desc: 'Turn part of a video into an animated GIF, choosing its size, speed, frame rate and colours',
    keywords: ['mp4 to gif', 'gif from video', 'convert video to gif', 'webm to gif', 'mov to gif', 'animated gif from video', 'make a gif from a video'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Type where the GIF should start and how long it lasts, then pick its width, speed and colours.',
        'Press Make GIF, check the preview and download it.',
      ],
      features: ['Start time and length', 'Shared or per-frame palettes', 'Speed and loop control', 'Nothing is uploaded'],
    },
    load: bindSpec('file', frameSpecs, 'videoToGif'),
  },

  // ── Inspecting ────────────────────────────────────────────────────────────
  {
    id: 'media-inspector', name: 'Media Inspector', icon: ScanSearch, kind: 'file',
    desc: 'See a video or audio file’s format, codecs, length, resolution, frame rate, bit rates and tracks',
    keywords: ['media info', 'mediainfo', 'video info', 'audio info', 'codec checker', 'what codec is this', 'video metadata', 'audio metadata', 'bitrate checker', 'sample rate'],
    guide: {
      steps: [
        'Drop a video or audio file in the box above, or click to choose it.',
        'The report appears straight away: container, codecs, length, resolution, frame rate, bit rates, channels and every track.',
        'Copy the report or download it as text or JSON.',
      ],
      features: ['Video and audio files', 'Measured frame rate and bit rates', 'Text or JSON report', 'Nothing is uploaded'],
    },
    load: bindSpec('file', inspectSpecs, 'mediaInspector'),
  },
  {
    id: 'video-inspector', name: 'Video Inspector', icon: FileVideoCamera, kind: 'file',
    desc: 'Check a video’s codec, resolution, frame rate, bit rate, length, rotation and sound tracks',
    keywords: ['video info', 'video metadata', 'video codec checker', 'check video resolution', 'video frame rate', 'video bitrate', 'mp4 info'],
    guide: {
      steps: [
        'Drop a video in the box above, or click to choose it.',
        'Read its codec, resolution, frame rate, bit rate, length, rotation and sound tracks straight away.',
        'Copy the report or download it as text or JSON.',
      ],
      features: ['MP4, MOV, WebM, MKV and MPEG-TS', 'Measured frame rate and bit rates', 'Text or JSON report', 'Nothing is uploaded'],
    },
    load: bindSpec('file', inspectSpecs, 'videoInspector'),
  },

  // ── Re-encode or remux with the shared engine ─────────────────────────────
  {
    id: 'compress-video', name: 'Compress Video', icon: Shrink, kind: 'file',
    desc: 'Make a video file smaller by choosing a level or a target size, such as 25 MB for email',
    keywords: ['video compressor', 'reduce video size', 'shrink video', 'make video smaller', 'compress mp4', 'video size reducer', 'compress video for email', 'compress video for discord', 'video file too big'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Pick a compression level or type the file size you need, and lower the resolution if it should be smaller still.',
        'Press Compress video, wait for the progress bar, then check the preview and download the smaller file.',
      ],
      features: ['Target size for upload limits', 'Lower resolution in the same step', 'MP4 or WebM output', 'Nothing is uploaded'],
    },
    load: bindSpec('file', convertSpecs, 'compressVideo'),
  },
  {
    id: 'resize-video', name: 'Resize Video', icon: Scaling, kind: 'file',
    desc: 'Change a video’s resolution to 1080p, 720p or any size, keeping its shape',
    keywords: ['video resizer', 'change video resolution', 'scale video', 'downscale video', '1080p to 720p', '4k to 1080p', 'video dimensions', 'resize mp4'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Choose 1080p, 720p or another preset, a percentage, or an exact width and height.',
        'Press Resize video and download the result when the progress bar is full.',
      ],
      features: ['Presets from 240p to 4K', 'Keeps the aspect ratio', 'Portrait videos handled correctly', 'Nothing is uploaded'],
    },
    load: bindSpec('file', convertSpecs, 'resizeVideo'),
  },
  {
    id: 'rotate-video', name: 'Rotate Video', icon: RotateCw, kind: 'file',
    desc: 'Turn a video 90° or 180° (without quality loss for MP4 and MOV), or mirror it',
    keywords: ['flip video', 'mirror video', 'turn video sideways', 'fix video orientation', 'rotate mp4', 'video upside down', 'rotate video 90 degrees'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Choose how to turn it and whether to mirror it.',
        'Press Rotate video and download the result.',
      ],
      features: ['90°, 180° and 270° turns', 'Mirror left to right or top to bottom', 'Lossless turns for MP4 and MOV', 'Nothing is uploaded'],
    },
    load: bindSpec('file', convertSpecs, 'rotateVideo'),
  },
  {
    id: 'video-speed-changer', name: 'Video Speed Changer', icon: Gauge, kind: 'file',
    desc: 'Speed up or slow down a video, keeping voices natural or letting the pitch follow',
    keywords: ['speed up video', 'slow down video', 'slow motion video', 'fast forward video', 'change video speed', 'change playback speed', 'video speed'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Choose the new speed and what should happen to the sound.',
        'Press Change speed and download the result when the progress bar is full.',
      ],
      features: ['From 0.1× to 8×', 'Natural-sounding voices', 'Tape-style pitch or no sound', 'Nothing is uploaded'],
    },
    load: bindSpec('file', convertSpecs, 'changeVideoSpeed'),
  },
  {
    id: 'mute-video', name: 'Mute Video', icon: VolumeX, kind: 'file',
    desc: 'Remove the sound from a video and keep the picture exactly as it is',
    keywords: ['remove audio from video', 'remove sound from video', 'silent video', 'mute mp4', 'strip audio', 'delete audio track'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Press Remove sound.',
        'Download the silent copy. The picture is copied untouched.',
      ],
      features: ['No re-encoding, no quality loss', 'Seconds even for long videos', 'Keeps the original format', 'Nothing is uploaded'],
    },
    load: bindSpec('file', convertSpecs, 'muteVideo'),
  },
  {
    id: 'extract-audio', name: 'Extract Audio from Video', icon: AudioLines, kind: 'file',
    desc: 'Save the sound of a video as its own file: the original track, WAV, M4A or OGG',
    keywords: ['video to audio', 'extract sound from video', 'mp4 to m4a', 'video to wav', 'rip audio from video', 'get audio from video', 'audio extractor'],
    load: bindSpec('file', convertSpecs, 'extractAudio'),
  },
  {
    id: 'video-converter', name: 'Video Converter', icon: RefreshCw, kind: 'file',
    desc: 'Convert videos between MP4, WebM, MOV and MKV, copying streams when they already fit',
    keywords: ['convert video', 'mov to mp4', 'mkv to mp4', 'webm to mp4', 'mp4 to webm', 'video format converter', 'change video format', 'hevc to h264'],
    guide: {
      steps: [
        'Drop the video in the box above, or click to choose it.',
        'Choose the format to convert to, and a codec if you need a particular one.',
        'Press Convert video. Files that only change type are done in seconds; re-encoding takes longer.',
      ],
      features: ['MP4, WebM, MOV and MKV', 'Lossless when streams already fit', 'H.264, H.265, VP9 and AV1', 'Nothing is uploaded'],
    },
    load: bindSpec('file', convertSpecs, 'videoConverter'),
  },
]
