// File-shell specs for the video conversion tools: mute, extract audio, rotate, resize,
// compress and convert. Each one plans a job for the shared engine
// (media-video-engine.js), which copies streams when it can and re-encodes with the
// browser's WebCodecs encoders when it must.
import {
  videoJob, convertFile, sizeResult, codecsOf, containerCodecs, reencodeNote, acceptedAacKbps, aacAccepts, canMakeH264, canReencodeVideo, canReencodeAudio,
  Quality, AudioSample,
} from './media-video-engine.js'
import { VIDEO_ACCEPT, CONTAINERS, audioContainerForCodec, codecLabel, sameContainer } from './media-video-names.js'
import {
  SIZE_PRESETS, resizePlan, sizeLabel, orientationPlan, compressionBitrate, targetSizeBitrate, formatBitrate, formatFps, speedPlan,
  frameRateCap, overTargetNote, MB,
} from './media-video-math.js'
import { formatDuration } from './media-video-time.js'
import { SpeedResampler, TimeStretcher } from './media-video-speed.js'
import { formatBytes, formatNumber } from '../util.js'

const PRIVATE = 'Your video is processed on this device and never uploaded.'
const NO_TAGS = 'The new file leaves out the original’s tags, such as its title, recording date, location and camera model.'
const SLOW = 'Re-encoding runs at your device’s speed: a few minutes of HD video usually takes a minute or two. Keep this tab open until it finishes.'
const notesWith = (...lines) => lines.filter(Boolean)

const FORMAT_SAME = { value: 'same', label: 'Same as the original (MP4 if it cannot be written)' }

// ── Mute ──────────────────────────────────────────────────────────────────────

export const muteVideo = {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video to remove its sound',
  actionLabel: 'Remove sound',
  notes: [
    'The picture is copied exactly as it is: no quality loss, and it takes seconds even for long videos.',
    PRIVATE, NO_TAGS,
  ],
  run(files, options, ctx) {
    return videoJob(files[0], ctx, (info) => {
      if (!info.video) return { error: 'This file has no video picture, only sound.' }
      if (!info.audio) return { result: { note: 'This video has no sound track, so there is nothing to remove.' } }
      return { container: 'same', audio: { discard: true }, requireVideo: true, suffix: 'muted', label: 'Removing the sound' }
    })
  },
}

// ── Extract audio ─────────────────────────────────────────────────────────────

const AUDIO_TARGETS = {
  wav: { container: 'wav', label: 'WAV', audio: () => ({ codec: 'pcm-s16' }) },
  m4a: { container: 'mp4', label: 'M4A (AAC)', lossy: true, audio: kbps => ({ codec: 'aac', quality: new Quality({ bitrate: kbps * 1000 }) }) },
  ogg: { container: 'ogg', label: 'OGG (Opus)', lossy: true, audio: kbps => ({ codec: 'opus', quality: new Quality({ bitrate: kbps * 1000 }) }) },
}

export const extractAudio = {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video to take the sound from',
  actionLabel: 'Extract audio',
  options: [
    {
      key: 'format', label: 'Save the sound as', type: 'select', default: 'original', wide: true,
      choices: [
        { value: 'original', label: 'Original sound, no re-encoding (best quality, fastest)' },
        { value: 'wav', label: 'WAV (uncompressed, opens everywhere, large)' },
        { value: 'm4a', label: 'M4A (AAC, small, plays everywhere)' },
        { value: 'ogg', label: 'OGG (Opus, smallest)' },
      ],
      help: 'Original keeps the sound exactly as it is in the video: AAC becomes .m4a, MP3 .mp3, Opus and Vorbis .ogg, FLAC .flac.',
    },
    {
      key: 'bitrate', label: 'Quality', type: 'select', default: '192',
      choices: [
        { value: '96', label: '96 kbit/s (speech)' },
        { value: '128', label: '128 kbit/s (good)' },
        { value: '192', label: '192 kbit/s (very good)' },
        { value: '256', label: '256 kbit/s (best)' },
      ],
      show: v => v.format === 'm4a' || v.format === 'ogg',
    },
  ],
  notes: [
    'MP3 is only offered as “Original” for videos whose sound is already MP3, because browsers have no built-in MP3 encoder.',
    PRIVATE, NO_TAGS,
  ],
  run(files, options, ctx) {
    return videoJob(files[0], ctx, async (info) => {
      if (!info.audio) return { error: 'This video has no sound track.' }
      const target = AUDIO_TARGETS[options.format]
      const container = target ? target.container : audioContainerForCodec(info.audio.codec)
      const asked = Number(options.bitrate) || 192
      // AAC encoders take only some rates (Windows: 96 to 192 kbit/s), so use the nearest one offered.
      const kbps = options.format === 'm4a' ? await acceptedAacKbps(asked, aacAccepts(info.audio)) : asked
      return {
        container,
        video: { discard: true },
        audio: target ? target.audio(kbps) : {},
        requireAudio: true,
        suffix: 'audio',
        label: 'Extracting the sound',
        finish: out => sizeResult(files[0], out, [
          {
            label: 'Sound',
            value: target ? `${target.label}${target.lossy ? `, ${kbps} kbit/s` : ''}` : `${codecLabel(info.audio.codec, info.audio.codecString)} (copied)`,
          },
          { label: 'Length', value: formatDuration(info.duration) },
        ], [kbps !== asked ? `This browser’s AAC encoder does not offer ${asked} kbit/s, so ${kbps} kbit/s was used.` : '']),
      }
    })
  },
}

// ── Rotate and flip ───────────────────────────────────────────────────────────

const ROTATIONS = { 0: 'No turn', 90: '90° clockwise', 180: '180°', 270: '90° counter-clockwise' }

export const rotateVideo = {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video to rotate or flip',
  actionLabel: 'Rotate video',
  options: [
    {
      key: 'rotate', label: 'Turn', type: 'select', default: '90',
      choices: [
        { value: '90', label: '90° clockwise (right)' },
        { value: '270', label: '90° counter-clockwise (left)' },
        { value: '180', label: '180° (upside down)' },
        { value: '0', label: 'Do not turn' },
      ],
    },
    {
      key: 'flip', label: 'Mirror', type: 'select', default: 'none',
      choices: [
        { value: 'none', label: 'No mirroring' },
        { value: 'horizontal', label: 'Left to right (selfie fix)' },
        { value: 'vertical', label: 'Top to bottom' },
      ],
    },
    {
      key: 'bake', label: 'Turn the pixels themselves (re-encode)', type: 'toggle', default: false, wide: true,
      help: 'Off: turns of MP4 and MOV files are saved as an orientation flag that players follow, which is instant and lossless. Turn on for apps that ignore the flag. Mirroring, and any change to WebM and MKV files, always re-encodes the picture.',
    },
  ],
  notes: [
    'Mirroring re-encodes the picture, so the mirrored video looks the same in every player.',
    SLOW, PRIVATE, NO_TAGS,
  ],
  run(files, options, ctx) {
    return videoJob(files[0], ctx, (info) => {
      if (!info.video) return { error: 'This file has no video picture.' }
      const turn = orientationPlan(options.rotate, options.flip)
      if (!turn.rotate && !turn.flip) return { error: 'Choose a turn or a mirror.' }
      const container = sameContainer(info.formatName)
      // Rotation flags are what phones write, so players follow them. A mirror flag is rare
      // and players may not apply it, so a mirror is always baked into the pixels.
      const flagOnly = !options.bake && !turn.flip && (container === 'mp4' || container === 'mov')
      return {
        container,
        video: { rotate: turn.rotate, flip: turn.flip, allowTransformationMetadata: flagOnly, ...(flagOnly ? {} : { quality: new Quality('high') }) },
        requireVideo: true,
        suffix: 'rotated',
        label: flagOnly ? 'Rotating' : 'Re-encoding the rotated video',
        finish: out => sizeResult(files[0], out, [
          { label: 'Turn', value: ROTATIONS[Number(options.rotate)] + (options.flip !== 'none' ? `, mirrored ${options.flip === 'vertical' ? 'top to bottom' : 'left to right'}` : '') },
          { label: 'How', value: flagOnly ? 'Orientation flag (no re-encoding)' : 'Re-encoded' },
        ]),
      }
    })
  },
}

// ── Resize ────────────────────────────────────────────────────────────────────

const QUALITY_CHOICES = [
  { value: 'very-high', label: 'Very high (larger file)' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low (smaller file)' },
]

export const resizeVideo = {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video to resize',
  actionLabel: 'Resize video',
  options: [
    {
      key: 'size', label: 'New size', type: 'select', default: '720',
      choices: [
        ...SIZE_PRESETS,
        { value: 'percent', label: 'A percentage' },
        { value: 'width', label: 'A width (height follows)' },
        { value: 'box', label: 'An exact width and height' },
      ],
      help: 'Presets set the shorter side, so a portrait phone video at 720p becomes 720 × 1280.',
    },
    { key: 'percent', label: 'Scale', type: 'number', default: 50, min: 1, max: 400, step: 1, unit: '%', show: v => v.size === 'percent' },
    { key: 'width', label: 'Width', type: 'number', default: 1280, min: 16, max: 7680, step: 2, unit: 'px', show: v => v.size === 'width' || v.size === 'box' },
    { key: 'height', label: 'Height', type: 'number', default: 720, min: 16, max: 7680, step: 2, unit: 'px', show: v => v.size === 'box' },
    {
      key: 'fit', label: 'When the shape differs', type: 'select', default: 'contain', show: v => v.size === 'box',
      choices: [
        { value: 'contain', label: 'Fit inside, with black bars' },
        { value: 'cover', label: 'Fill, cropping the edges' },
        { value: 'fill', label: 'Stretch to fill' },
      ],
    },
    { key: 'upscale', label: 'Allow enlarging', type: 'toggle', default: false, help: 'Making a video bigger does not add detail.' },
    {
      key: 'format', label: 'Save as', type: 'select', default: 'same',
      choices: [FORMAT_SAME, { value: 'mp4', label: 'MP4' }, { value: 'webm', label: 'WebM' }],
    },
    { key: 'quality', label: 'Quality', type: 'select', default: 'high', choices: QUALITY_CHOICES },
  ],
  notes: notesWith(SLOW, PRIVATE, NO_TAGS, reencodeNote()),
  run(files, options, ctx) {
    return videoJob(files[0], ctx, async (info) => {
      if (!info.video) return { error: 'This file has no video picture.' }
      const target = options.size === 'percent' ? { percent: options.percent }
        : options.size === 'width' ? { width: options.width }
          : options.size === 'box' ? { width: options.width, height: options.height }
            : { shortSide: Number(options.size) }
      const plan = resizePlan(info.video, target, { allowUpscale: options.upscale })
      if (plan.error) return { error: plan.error }
      // The sound is copied, except into an MP4 or MOV whose players may not play it (a WebM's Opus): that becomes AAC.
      const key = options.format === 'same' ? sameContainer(info.formatName) : options.format
      const sound = await playableSound(info.audio, key, { kbps: AAC_KBPS_FOR[options.quality] })
      return {
        container: key,
        video: { width: plan.width, height: plan.height, fit: options.size === 'box' ? options.fit : 'fill', quality: new Quality(options.quality) },
        audio: sound.aac || undefined,
        requireVideo: true,
        suffix: `${plan.width}x${plan.height}`,
        label: 'Resizing',
        finish: async out => sizeResult(files[0], out, [
          { label: 'Size', value: `${sizeLabel(info.video.width, info.video.height)} → ${sizeLabel(plan.width, plan.height)}` },
        ], await soundNote(key, out, sound.why)),
      }
    })
  },
}

// ── Compress ──────────────────────────────────────────────────────────────────

const AUDIO_KEEP = 'keep'

/**
 * Compress Video's sound: { audio (mediabunny options), bits (the bit rate the size sums count
 * on), why, note }. "Keep" copies sound that suits the format and re-encodes the rest at
 * 128 kbit/s; a chosen rate re-encodes it. In an MP4, by the converter's rules, sound its players
 * may not handle and all re-encoded sound become AAC at the nearest rate this browser accepts.
 * Where it cannot make AAC, kept sound is copied, and `why` (see reencodeBlocker) lets the
 * result say so.
 */
export async function compressSound(audio, options) {
  if (!audio || options.audio === 'remove') return { audio: { discard: true }, bits: 0, why: '', note: '' }
  const keep = options.audio === AUDIO_KEEP
  const asked = keep ? 128 : Number(options.audio)
  const { aac, kbps, why } = await playableSound(audio, options.format, { reencode: !keep, kbps: asked })
  if (aac) {
    const note = !keep && kbps !== asked ? `This browser’s AAC encoder does not offer ${asked} kbit/s, so ${kbps} kbit/s was used.` : ''
    return { audio: aac, bits: kbps * 1000, why, note }
  }
  if (keep && containerCodecs(options.format).audio.includes(audio.codec)) return { audio: {}, bits: audio.bitrate || 128000, why, note: '' }
  return { audio: { quality: new Quality({ bitrate: asked * 1000 }) }, bits: asked * 1000, why, note: '' }
}

export const compressVideo = {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video to compress',
  actionLabel: 'Compress video',
  options: [
    {
      key: 'mode', label: 'Compress by', type: 'select', default: 'level',
      choices: [
        { value: 'level', label: 'Compression level' },
        { value: 'size', label: 'Target file size' },
      ],
    },
    {
      key: 'level', label: 'Level', type: 'select', default: 'medium', show: v => v.mode === 'level',
      choices: [
        { value: 'light', label: 'Light (aims for about 70% of the size)' },
        { value: 'medium', label: 'Balanced (aims for about half)' },
        { value: 'strong', label: 'Strong (aims for about a third)' },
        { value: 'max', label: 'Maximum (aims for about a fifth)' },
      ],
    },
    { key: 'targetMb', label: 'Target size', type: 'number', default: 25, min: 0.5, max: 4096, step: 0.5, unit: 'MB', show: v => v.mode === 'size', help: 'For upload limits: email often allows 25 MB.' },
    {
      key: 'resolution', label: 'Largest size', type: 'select', default: 'keep',
      choices: [
        { value: 'keep', label: 'Keep the resolution' },
        { value: '1080', label: '1080p' },
        { value: '720', label: '720p' },
        { value: '480', label: '480p' },
        { value: '360', label: '360p' },
      ],
      help: 'Lowering the resolution saves the most space. Smaller videos are never enlarged.',
    },
    {
      key: 'audio', label: 'Sound', type: 'select', default: AUDIO_KEEP,
      choices: [
        { value: AUDIO_KEEP, label: 'Keep as it is (if it fits the format)' },
        { value: '128', label: 'Compress to 128 kbit/s' },
        { value: '64', label: 'Compress to 64 kbit/s (speech)' },
        { value: 'remove', label: 'Remove the sound' },
      ],
      help: v => (v.format === 'mp4' ? 'In an MP4, sound other than AAC or MP3 (such as a WebM’s Opus) becomes AAC, which phones, TVs and Apple apps play.' : ''),
    },
    {
      key: 'format', label: 'Save as', type: 'select', default: 'mp4',
      choices: [
        { value: 'mp4', label: 'MP4 (plays everywhere)' },
        { value: 'webm', label: 'WebM (VP9: smaller, slower to make)' },
      ],
    },
  ],
  notes: notesWith(
    'Sizes are targets: the encoder lands close, but the exact result depends on the video.',
    SLOW, PRIVATE, NO_TAGS, reencodeNote(),
  ),
  run(files, options, ctx) {
    const file = files[0]
    return videoJob(file, ctx, async (info) => {
      if (!info.video) return { error: 'This file has no video picture.' }
      if (!(info.duration > 0)) return { error: 'The length of this video could not be read.' }
      const src = info.video
      let width = src.width
      let height = src.height
      if (options.resolution !== 'keep') {
        const plan = resizePlan(src, { shortSide: Number(options.resolution) })
        if (!plan.error) ({ width, height } = plan)
      }
      const sourceAudio = info.audio ? (info.audio.bitrate || 128000) : 0
      const sound = await compressSound(info.audio, options)
      const { audio, bits: audioBits } = sound
      // mediabunny's Quality takes whole bits per second.
      const sourceVideo = Math.round(Math.max(50000, file.size * 8 / info.duration - sourceAudio))
      let videoBitrate
      let limited = false
      if (options.mode === 'size') {
        // Judge "already small enough" by the file itself: a file just under the target would
        // otherwise be re-encoded for nothing, and one made big by its sound (which the Sound
        // option may shrink) would wrongly be called small enough.
        if (file.size <= options.targetMb * MB && width === src.width) {
          return { error: `This video is already ${formatBytes(file.size)}, within ${formatNumber(options.targetMb, 2)} MB. Choose a smaller target, or keep the original.` }
        }
        const fit = targetSizeBitrate({ targetBytes: options.targetMb * MB, duration: info.duration, audioBitrate: audioBits })
        if (fit.error) return { error: fit.error }
        videoBitrate = Math.min(fit.videoBitrate, sourceVideo)
      } else {
        ({ bitrate: videoBitrate, limited } = compressionBitrate({
          sourceBitrate: sourceVideo, level: options.level, sourcePixels: src.width * src.height, outputPixels: width * height, fps: src.fps || 30,
        }))
      }
      const resized = width !== src.width || height !== src.height
      return {
        container: options.format,
        video: { ...(resized ? { width, height, fit: 'fill' } : {}), quality: new Quality({ bitrate: videoBitrate }), forceTranscode: true },
        audio,
        requireVideo: true,
        suffix: 'compressed',
        label: 'Compressing',
        async finish(out) {
          const extra = []
          if (out.data.length >= file.size) {
            extra.push('The result is not smaller than the original: the video was already compressed efficiently. Keep the original, or try a lower resolution.')
          } else if (limited) {
            extra.push('This video was already compressed tightly, so it was reduced less than the chosen level to stay watchable. Lowering the resolution saves more.')
          }
          if (options.mode === 'size') extra.push(overTargetNote(out.data.length, options.targetMb))
          extra.push(sound.note, ...await soundNote(options.format, out, sound.why))
          return sizeResult(file, out, [
            ...(resized ? [{ label: 'Size', value: `${sizeLabel(src.width, src.height)} → ${sizeLabel(width, height)}` }] : []),
            { label: 'Video bit rate', value: formatBitrate(videoBitrate) },
          ], extra)
        },
      }
    })
  },
}

// ── Convert ───────────────────────────────────────────────────────────────────

const CODEC_NAMES = { avc: 'H.264', hevc: 'H.265 (HEVC)', vp9: 'VP9', vp8: 'VP8', av1: 'AV1' }
const codecChoice = (value, note) => ({ value, label: `${CODEC_NAMES[value]}${note ? ` (${note})` : ''}` })
const AUTO = { value: 'auto', label: 'Automatic (keep the original when it suits the format)' }

// MP4 and MOV can hold almost any codec, but the players these files are made for (QuickTime and
// other Apple apps, iPhones, TVs, most phones) play only some. "Automatic" copies just those and
// re-encodes the rest to H.264 and AAC, so a WebM's VP8 or VP9 and Opus are not passed off as a
// MOV for Apple apps. Where this browser cannot decode the original or make H.264 or AAC, the
// track is copied as it is (rather than lost) and the result says so.
const PLAYS_IN = {
  mp4: { video: ['avc', 'hevc'], audio: codec => ['aac', 'mp3', 'ac3', 'eac3'].includes(codec) },
  mov: { video: ['avc', 'hevc', 'prores'], audio: codec => ['aac', 'mp3', 'ac3', 'eac3'].includes(codec) || /^(pcm-|ulaw$|alaw$)/.test(codec) },
}
const AAC_KBPS_FOR = { 'very-high': 256, high: 192, medium: 128, low: 96 }

const chosenVideoCodec = options => ({ mp4: options.codec, mkv: options.codec, mov: options.movCodec, webm: options.webmCodec }[options.format] || 'auto')

/**
 * Why a track cannot be re-encoded here, or '' when it can: 'no-codecs' (no WebCodecs),
 * 'decode' (this browser cannot decode the original) or 'encode' (it cannot make the target
 * codec). decodes() and encodes() resolve to booleans and are only asked when needed.
 */
export async function reencodeBlocker({ webcodecs, decodes, encodes }) {
  if (!webcodecs) return 'no-codecs'
  if (!(await decodes())) return 'decode'
  if (!(await encodes())) return 'encode'
  return ''
}

/**
 * What the converter does with the picture: copy it, or re-encode it (and why). Pure, so it
 * is tested in Node. `video` is probe()'s video facts ({ codec, rotation, width, height }).
 * `canMakeH264` is false when this browser cannot turn this picture into H.264: Automatic then
 * copies a codec that MP4 or MOV can hold instead of failing.
 * Returns { copy, options (mediabunny video options), note }.
 */
export function converterVideoPlan(video, options, { canMakeH264: h264 = true } = {}) {
  const chosen = chosenVideoCodec(options)
  const players = PLAYS_IN[options.format]
  const holds = containerCodecs(options.format).video.includes(video.codec)
  const codecFits = chosen === 'auto'
    ? (players ? players.video.includes(video.codec) || (!h264 && holds) : holds)
    : chosen === video.codec
  // MKV and WebM cannot store a rotation flag, so mediabunny re-encodes a turned (phone)
  // video upright; say so instead of reporting the picture as copied.
  const keepsRotation = !video.rotation || options.format === 'mp4' || options.format === 'mov'
  const copy = !options.reencode && codecFits && keepsRotation
  // Re-encoding into MP4 or MOV makes H.264, which they are expected to hold, unless another codec was chosen.
  const codec = chosen !== 'auto' ? chosen : players ? 'avc' : null
  // H.264 and HEVC encoders take only even sizes, and mediabunny rounds a size only when it is
  // given one. Left alone, a picture with an odd side (a window or tab recording, a cropped
  // clip) is refused as if this browser could not encode the codec at all.
  const odd = !copy && (codec === 'avc' || codec === 'hevc') && (video.width % 2 === 1 || video.height % 2 === 1)
  const size = odd ? { width: evenUp(video.width), height: evenUp(video.height) } : null
  return {
    copy,
    options: copy ? {} : { quality: new Quality(options.quality), forceTranscode: true, ...(codec ? { codec } : {}), ...(size ? { ...size, fit: 'fill' } : {}) },
    note: [
      !options.reencode && codecFits && !keepsRotation
        ? `The picture was re-encoded because ${CONTAINERS[options.format].label} files cannot store the original’s rotation flag; the turn is now part of the picture.`
        : '',
      size
        ? `${CODEC_NAMES[codec]} video needs an even width and height, so the picture was stretched by one pixel from ${sizeLabel(video.width, video.height)} to ${sizeLabel(size.width, size.height)}.`
        : '',
    ].filter(Boolean).join(' '),
  }
}

/** The next even number: H.264 and HEVC pictures have even sides. */
const evenUp = n => n + (n % 2)

/**
 * The converter's mediabunny audio options. Sound MP4 and MOV players handle (AAC, MP3, AC-3,
 * E-AC-3, and PCM in MOV) is copied; other sound is re-encoded to AAC at `aacKbps`, a rate this
 * browser's AAC encoder accepts. Without an AAC encoder (aacKbps null) the sound is left to
 * mediabunny, which copies it when the container can hold it. Sound this browser cannot decode
 * (`blocker` 'decode' or 'no-codecs') is always copied, as re-encoding it would lose it. The
 * result then says what it got.
 */
export function converterAudioPlan(audio, options, aacKbps, blocker = '') {
  if (aacKbps && wantsAac(audio, options.format, options.reencode)) return aacOptions(aacKbps)
  if (blocker === 'decode' || blocker === 'no-codecs') return {}
  return options.reencode ? { quality: new Quality(options.quality), forceTranscode: true } : {}
}

/**
 * Whether an MP4 or MOV result (`key`) should make this sound AAC for its players: when they may
 * not play its codec, or when it is re-encoded anyway (`reencode`: a new bit rate or speed), so
 * the encoder does not pick Opus. Never for other containers.
 */
export function wantsAac(audio, key, reencode = false) {
  const players = PLAYS_IN[key]
  return !!players && (!!reencode || !players.audio(audio.codec))
}

function aacOptions(kbps) {
  return { codec: 'aac', quality: new Quality({ bitrate: kbps * 1000 }), forceTranscode: true }
}

/**
 * Whether this browser can turn this sound (probe()'s facts) into AAC: resolves to { kbps, why },
 * kbps being the rate nearest `wanted` its AAC encoder accepts (Windows: 96 to 192 kbit/s), or
 * null when it cannot make AAC, and why the reencodeBlocker reason ('' when it can).
 */
export async function aacSupport(audio, wanted) {
  const accepts = aacAccepts(audio)
  let kbps = null
  const why = await reencodeBlocker({
    webcodecs: canReencodeAudio(),
    decodes: () => audio.track.canDecode().catch(() => false),
    encodes: async () => {
      kbps = await acceptedAacKbps(wanted, accepts)
      return accepts(kbps)
    },
  })
  return { kbps: why ? null : kbps, why }
}

/**
 * Sound for the tools that re-encode the picture (Compress, Resize, Video Speed), by the
 * converter's rules: when wantsAac(), resolves to { aac: mediabunny options for AAC at the rate
 * nearest `kbps` this browser accepts, kbps, why: '' }. Otherwise aac is null and the tool keeps
 * its own plan; when that is because this browser cannot make AAC, `why` (see reencodeBlocker)
 * lets soundNote() say so.
 */
export async function playableSound(audio, key, { reencode = false, kbps = 192 } = {}) {
  if (!audio || !wantsAac(audio, key, reencode)) return { aac: null, kbps: null, why: '' }
  const support = await aacSupport(audio, kbps)
  return { aac: support.kbps ? aacOptions(support.kbps) : null, kbps: support.kbps, why: support.why }
}

/** The note for an MP4 or MOV result whose sound its players may not handle (see playbackNotes); none otherwise. */
async function soundNote(key, out, why) {
  if (!PLAYS_IN[key] || !out.kept?.audio) return []
  return playbackNotes(key, { audio: (await codecsOf(out.data)).audio }, { audio: why })
}

const VIDEO_WHY = {
  chosen: 'Choose H.264 for a file that plays almost everywhere.',
  'no-codecs': 'This browser cannot re-encode video, so it was copied as it is.',
  decode: 'This browser cannot decode it, so it was copied as it is instead of being turned into H.264.',
  encode: 'This browser cannot make H.264 video, so it was copied as it is.',
}
const SOUND_WHY = {
  'no-codecs': 'This browser cannot re-encode sound, so it was copied as it is.',
  decode: 'This browser cannot decode it, so it was copied as it is instead of being turned into AAC.',
  encode: 'This browser cannot make AAC sound; Chrome or Edge on Windows or macOS, or Safari, can.',
}

/**
 * Notes for an MP4 or MOV result holding a codec its players may not handle, with the reason:
 * `why` is { video, audio }, each 'chosen', 'no-codecs', 'decode' or 'encode' (see reencodeBlocker).
 */
export function playbackNotes(format, codecs, why = {}) {
  const players = PLAYS_IN[format]
  if (!players) return []
  const label = CONTAINERS[format].label.split(' ')[0]
  const name = codec => codecLabel(codec).split(',')[0]
  const notes = []
  if (codecs.video && !players.video.includes(codecs.video.codec)) {
    notes.push(`The picture is ${name(codecs.video.codec)}, which QuickTime, iPhones and many TVs may not play in ${label} files. ${VIDEO_WHY[why.video] || VIDEO_WHY.chosen}`)
  }
  if (codecs.audio && !players.audio(codecs.audio.codec)) {
    notes.push(`The sound is ${name(codecs.audio.codec)}, which QuickTime, iPhones and many TVs may not play. ${SOUND_WHY[why.audio] || SOUND_WHY.encode}`)
  }
  return notes
}

export const videoConverter = {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video to convert',
  actionLabel: 'Convert video',
  options: [
    {
      key: 'format', label: 'Convert to', type: 'select', default: 'mp4',
      choices: [
        { value: 'mp4', label: 'MP4 (plays almost everywhere)' },
        { value: 'webm', label: 'WebM (for websites)' },
        { value: 'mov', label: 'MOV (QuickTime, Apple apps)' },
        { value: 'mkv', label: 'MKV (Matroska)' },
      ],
    },
    {
      key: 'codec', label: 'Video codec', type: 'select', default: 'auto', show: v => v.format === 'mp4' || v.format === 'mkv',
      choices: [AUTO, codecChoice('avc', 'most compatible'), codecChoice('hevc', 'smaller, newer devices'), codecChoice('vp9'), codecChoice('av1', 'smallest, slow to make')],
      help: v => (v.format === 'mp4' ? 'Automatic copies H.264 and HEVC and re-encodes other video to H.264, so the file plays in QuickTime and on phones and TVs.' : ''),
    },
    {
      key: 'movCodec', label: 'Video codec', type: 'select', default: 'auto', show: v => v.format === 'mov',
      choices: [AUTO, codecChoice('avc', 'most compatible'), codecChoice('hevc', 'smaller')],
      help: 'Automatic copies H.264 and HEVC and re-encodes other video to H.264, which QuickTime and Apple apps play.',
    },
    {
      key: 'webmCodec', label: 'Video codec', type: 'select', default: 'auto', show: v => v.format === 'webm',
      choices: [AUTO, codecChoice('vp9', 'recommended'), codecChoice('vp8', 'older players'), codecChoice('av1', 'smallest, slow to make')],
    },
    { key: 'quality', label: 'Quality when re-encoding', type: 'select', default: 'high', choices: QUALITY_CHOICES },
    {
      key: 'reencode', label: 'Always re-encode', type: 'toggle', default: false, wide: true,
      help: 'Off: picture and sound that already suit the new format are copied as they are, which is fast and lossless.',
    },
    {
      key: 'keepTags', label: 'Keep the original tags', type: 'toggle', default: false, wide: true,
      help: 'Copies the title, comment, dates and cover picture and, when the file type stays the same, details such as where it was filmed and the camera model. Off: the new file has none of them.',
    },
  ],
  notes: notesWith(
    'Changing only the file type (for example MKV with H.264 to MP4) takes seconds and loses nothing; changing the codec re-encodes the video.',
    'For MP4 and MOV, Automatic re-encodes video other than H.264 or HEVC to H.264, and sound other than AAC or MP3 (or PCM in MOV) to AAC where the browser can make it, so the file plays in QuickTime and on phones and TVs.',
    SLOW, PRIVATE,
  ),
  run(files, options, ctx) {
    const file = files[0]
    return videoJob(file, ctx, async (info, input) => {
      if (!info.video) return { error: 'This file has no video picture. For sound only, use an audio converter.' }
      const players = PLAYS_IN[options.format]
      const chosen = chosenVideoCodec(options)
      // For MP4 and MOV, find out whether a track their players may not handle can be re-encoded here.
      let videoWhy = chosen === 'auto' ? '' : 'chosen'
      if (players && chosen === 'auto' && !options.reencode && !players.video.includes(info.video.codec)) {
        videoWhy = await reencodeBlocker({
          webcodecs: canReencodeVideo(), decodes: () => info.video.track.canDecode().catch(() => false), encodes: () => canMakeH264(info.video),
        })
      }
      const { copy: copyVideo, options: video, note: pictureNote } = converterVideoPlan(info.video, options, { canMakeH264: !videoWhy || videoWhy === 'chosen' })
      let aacKbps = null
      let audioWhy = ''
      if (info.audio && wantsAac(info.audio, options.format, options.reencode)) {
        // AAC encoders take only some rates (Windows: 96 to 192 kbit/s); none means no AAC here.
        ({ kbps: aacKbps, why: audioWhy } = await aacSupport(info.audio, AAC_KBPS_FOR[options.quality] || 192))
      }
      const audio = info.audio ? converterAudioPlan(info.audio, options, aacKbps, audioWhy) : {}
      const sameExtension = file.name.toLowerCase().endsWith(`.${CONTAINERS[options.format].video.ext}`)
      const plan = {
        container: options.format,
        video,
        audio,
        keepTags: !!options.keepTags,
        requireVideo: true,
        suffix: sameExtension ? 'converted' : '',
        label: copyVideo ? 'Copying into the new format' : 'Converting',
        async finish(out) {
          const codecs = await codecsOf(out.data)
          const describe = (track, copied) => (track ? `${codecLabel(track.codec, track.codecString).split(',')[0]}${copied ? ' (copied)' : ''}` : 'None')
          const audioCopied = info.audio && codecs.audio?.codec === info.audio.codec && !audio.codec && !audio.forceTranscode
          return sizeResult(file, out, [
            { label: 'Video', value: describe(codecs.video, copyVideo) },
            { label: 'Sound', value: info.audio ? describe(codecs.audio, audioCopied) : 'None' },
          ], [pictureNote, ...playbackNotes(options.format, codecs, { video: videoWhy, audio: audioWhy })])
        },
      }
      // An MPEG-TS picture copied straight into an MKV would be left in a form Matroska does not hold.
      // It goes by way of an MP4, as long as the MP4 can hold the sound untouched too.
      const soundFitsMp4 = !info.audio || containerCodecs('mp4').audio.includes(info.audio.codec)
      if (!(copyVideo && options.format === 'mkv' && soundFitsMp4 && await hasInlineParameterSets(info.video))) return plan
      const out = await convertThroughMp4(file, input, plan, ctx)
      return { result: out ? await plan.finish(out) : {} }
    })
  },
}

/**
 * Whether an H.264 or HEVC picture is stored the way an MPEG-TS carries it: frames between start
 * codes with the parameter sets among them, and no separate record of those sets on the track.
 * Matroska needs that record and length-prefixed frames, and mediabunny's Matroska writer copies
 * packets as they are (its MP4 and MOV writer converts them).
 */
async function hasInlineParameterSets(video) {
  if (video.codec !== 'avc' && video.codec !== 'hevc') return false
  const config = await video.track.getDecoderConfig().catch(() => null)
  return !!config && !config.description
}

/**
 * Converts by way of an MP4 held in memory, whose writer gives a start-code picture its
 * parameter-set record and length-prefixed frames; the second pass then copies that into the
 * real target. The first pass only copies, so nothing is re-encoded that `plan` does not ask for.
 * Resolves like convertFile() (null when stopped).
 */
async function convertThroughMp4(file, input, plan, { progress, signal } = {}) {
  const half = from => (fraction, label) => progress?.(from + fraction / 2, label)
  const mp4 = await convertFile(file, { container: 'mp4', input, keepTags: plan.keepTags, requireVideo: true, label: plan.label }, { progress: half(0), signal })
  if (!mp4) return null
  const out = await convertFile(new File([mp4.data], file.name, { type: mp4.type }), plan, { progress: half(0.5), signal })
  return out && { ...out, notes: [...new Set([...mp4.notes, ...out.notes])] }
}

// ── Speed ─────────────────────────────────────────────────────────────────────

const SPEEDS = ['0.25', '0.5', '0.75', '1.25', '1.5', '2', '3', '4']

/**
 * A mediabunny audio `process` function that speeds sound up or slows it down.
 * mode 'pitch' keeps the pitch (time-stretch); 'tape' lets it rise and fall with the speed.
 * Output samples are numbered from a running counter, so they follow each other with no
 * gaps or overlaps (the encoder would fill gaps with silence).
 */
export function soundSpeedProcessor(mode, speed) {
  let engine = null
  let start = 0
  let written = 0
  return (sample) => {
    const channels = sample.numberOfChannels
    const rate = sample.sampleRate
    if (!engine) {
      engine = mode === 'tape' ? new SpeedResampler(channels, speed) : new TimeStretcher(channels, rate, speed)
      start = sample.timestamp / speed
    }
    const planes = []
    for (let c = 0; c < channels; c++) {
      const plane = new Float32Array(sample.numberOfFrames)
      sample.copyTo(plane, { planeIndex: c, format: 'f32-planar' })
      planes.push(plane)
    }
    const out = engine.push(planes)
    const frames = out[0]?.length || 0
    if (!frames) return null
    const data = new Float32Array(frames * channels)
    out.forEach((plane, c) => data.set(plane, c * frames))
    const result = new AudioSample({ data, format: 'f32-planar', numberOfChannels: channels, sampleRate: rate, timestamp: start + written / rate })
    written += frames
    return result
  }
}

/**
 * A mediabunny video `process` function that retimes frames for a new speed. With `capFps`
 * (speed-ups that would go above it), frames that land in an already filled 1 / capFps slot
 * are dropped and the rest are placed on that grid.
 *
 * The cap is applied here, on the new timestamps, and not with mediabunny's `frameRate`
 * option: that option also stamps the output track with the source-side rate (for example
 * 15 fps for 4× of a 30 fps video), so the muxer would snap the 60 fps result to 1/15 s
 * steps and give several frames the same time.
 */
export function speedFrameProcessor(speed, capFps = null) {
  const cap = capFps > 0 ? frameRateCap(capFps) : null
  return (sample) => {
    const time = sample.timestamp / speed
    if (!cap) {
      sample.setTimestamp(time)
      sample.setDuration(sample.duration / speed)
      return sample
    }
    const slot = cap(time)
    if (slot === null) return null
    sample.setTimestamp(slot)
    sample.setDuration(1 / capFps)
    return sample
  }
}

export const changeVideoSpeed = {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video to speed up or slow down',
  actionLabel: 'Change speed',
  options: [
    {
      key: 'speed', label: 'Speed', type: 'select', default: '2',
      choices: [
        ...SPEEDS.map(s => ({ value: s, label: `${s}× (${Number(s) < 1 ? 'slower' : 'faster'})` })),
        { value: 'custom', label: 'Another speed' },
      ],
    },
    { key: 'customSpeed', label: 'Custom speed', type: 'number', default: 1.5, min: 0.1, max: 8, step: 0.05, unit: '×', show: v => v.speed === 'custom' },
    {
      key: 'audio', label: 'Sound', type: 'select', default: 'pitch',
      choices: [
        { value: 'pitch', label: 'Keep the pitch (voices sound natural)' },
        { value: 'tape', label: 'Change the pitch with the speed, like a tape' },
        { value: 'remove', label: 'Remove the sound' },
      ],
      help: 'Keeping the pitch works best for speech and between 0.5× and 2×.',
    },
    {
      key: 'format', label: 'Save as', type: 'select', default: 'same',
      choices: [FORMAT_SAME, { value: 'mp4', label: 'MP4' }, { value: 'webm', label: 'WebM' }],
    },
    { key: 'quality', label: 'Quality', type: 'select', default: 'high', choices: QUALITY_CHOICES },
  ],
  notes: notesWith(
    'Sped-up videos keep at most 60 frames per second: extra frames are dropped rather than making a file that is hard to play.',
    SLOW, PRIVATE, NO_TAGS, reencodeNote(),
  ),
  run(files, options, ctx) {
    const file = files[0]
    return videoJob(file, ctx, async (info) => {
      if (!info.video) return { error: 'This file has no video picture.' }
      const speed = options.speed === 'custom' ? Number(options.customSpeed) : Number(options.speed)
      if (!(speed > 0)) return { error: 'Choose a speed.' }
      if (Math.abs(speed - 1) < 0.001) return { error: 'Choose a speed other than 1×.' }
      const plan = speedPlan({ speed, duration: info.duration, fps: info.video.fps })
      const video = {
        // Frames keep their pictures; only their times change (and some are dropped above 60 fps).
        process: speedFrameProcessor(speed, plan.keepFps ? plan.outputFps : null),
        quality: new Quality(options.quality),
      }
      const keepSound = info.audio && options.audio !== 'remove'
      // The sound is always re-encoded: an MP4 or MOV asks for AAC, so the encoder does not fall back to Opus.
      const key = options.format === 'same' ? sameContainer(info.formatName) : options.format
      const sound = keepSound ? await playableSound(info.audio, key, { reencode: true, kbps: AAC_KBPS_FOR[options.quality] }) : { aac: null, why: '' }
      const audio = keepSound ? { ...sound.aac, process: soundSpeedProcessor(options.audio, speed) } : { discard: true }
      const label = Number.isInteger(speed * 100) ? String(speed) : speed.toFixed(2)
      return {
        container: key,
        video,
        audio,
        requireVideo: true,
        suffix: `${label}x`,
        label: 'Changing the speed',
        finish: async out => sizeResult(file, out, [
          { label: 'Speed', value: `${label}×` },
          { label: 'Length', value: `${formatDuration(info.duration)} → ${formatDuration(plan.outputDuration)}` },
          ...(plan.outputFps ? [{ label: 'Frame rate', value: formatFps(plan.outputFps) }] : []),
        ], await soundNote(key, out, sound.why)),
      }
    })
  },
}
