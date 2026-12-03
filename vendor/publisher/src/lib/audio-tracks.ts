/**
 * 多音轨主音轨判定：下载器成品探测与监控器本机探测共用同一份规则，避免两端结论漂移。
 *
 * 容器证据（单轨、MP4 enabled、唯一 default、混流顺序）不足时依次：
 * 1. 排除解说、口述影像、听障等辅助轨后只剩一条主轨，直接确认；
 * 2. 主轨中只有一条 default，确认该轨；
 * 3. 剩余主轨 (编码, 声道, Atmos) 完全一致时，无论选哪条都不影响版本命名，按同规格确认；
 * 仍不唯一时保留全部候选，交给文件名消歧或人工选择，不猜测。
 */
import type { AudioTrack, MediaSpecs } from './actual-version'
import { audioCodecCode, audioCodecLabel } from './media-codec'

type Stream = Record<string, any>
type Audio = NonNullable<MediaSpecs['audio']>

/** 标题里写明的解说、导评与口述影像轨，不参与主音轨判定。 */
const auxiliaryTitle = /commentary|评论|导评|解说|口述|audio description|descriptive/i

const flag = (value: unknown) => value === 1 || value === true
const positive = (value: unknown): number => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0

// MKV 与 MP4 的标签键大小写不一（language / LANGUAGE），按小写匹配。
function tag(stream: Stream, key: string): string | undefined {
  const tags = stream?.tags
  if (!tags || typeof tags !== 'object') return undefined
  const name = Object.keys(tags).find(item => item.toLowerCase() === key)
  const value = name === undefined ? undefined : tags[name]
  const text = typeof value === 'string' ? value.replace(/\p{Cc}/gu, '').trim().slice(0, 160) : ''
  return text || undefined
}

/** 实测音轨编码；MKV 里的 DTS:X 编码名仍是 dts，只有 profile 或 MP4 样本类型能看出来。 */
export function audioStreamCodec(stream: Stream, sampleTag?: string): string | undefined {
  const entry = sampleTag || stream.codec_tag_string
  if (/^dts[xy]$/.test(entry || '') || (stream.codec_name === 'dts' && /DTS:X/i.test(String(stream.profile || '')))) return 'dtsx'
  return typeof stream.codec_name === 'string' && stream.codec_name && stream.codec_name !== 'unknown' ? stream.codec_name : undefined
}

/** Dolby Atmos 只能从 profile（如 Dolby Digital Plus + Dolby Atmos、JOC）看出。 */
export const audioStreamAtmos = (stream: Stream) => /atmos|\bjoc\b/i.test(String(stream.profile || ''))

/** ffprobe 音轨清单；index 为音轨序号（第几条音轨，从 0 起），与 MediaSpecs.audio.index 同一口径。 */
export function audioTracksFromStreams(streams: Stream[]): AudioTrack[] {
  return streams.filter(stream => stream?.codec_type === 'audio').map((stream, index) => {
    const disposition = stream.disposition ?? {}
    const language = tag(stream, 'language')?.toLowerCase()
    const title = tag(stream, 'title')
    const codec = audioStreamCodec(stream)
    const channels = positive(stream.channels)
    const auxiliary = flag(disposition.comment) || flag(disposition.visual_impaired) || flag(disposition.hearing_impaired)
      || auxiliaryTitle.test(title ?? '')

    return {
      index, ...(codec ? { codec } : {}), ...(channels ? { channels } : {}), ...(audioStreamAtmos(stream) ? { atmos: true } : {}),
      ...(language && language !== 'und' ? { language } : {}), ...(title ? { title } : {}),
      ...(flag(disposition.default) ? { default: true } : {}), ...(auxiliary ? { commentary: true } : {}),
    }
  })
}

/** 版本命名关心的音轨规格；DTS:X 与 DTS 分开。编码或声道未知时返回 undefined，不能参与同规格判定。 */
export function audioSpecKey(track: Pick<AudioTrack, 'codec' | 'channels' | 'atmos'>): string | undefined {
  const codec = track.codec?.toLowerCase() === 'dtsx' ? 'DTSX' : audioCodecCode(track.codec)
  if (!codec || !track.channels) return undefined
  return `${codec}|${track.channels}|${track.atmos ? 1 : 0}`
}

/** 唯一规格：候选非空、每条规格完整且去重后只剩一种。 */
function uniform(tracks: AudioTrack[]): boolean {
  const keys = new Set(tracks.map(audioSpecKey))
  return tracks.length > 0 && keys.size === 1 && !keys.has(undefined)
}

/**
 * 容器证据不足时的补充判定。defaults 为 false 时不采信 default 标记（MP4 由 tkhd enabled 决定，
 * FFmpeg 推断的 default 不可靠）。返回 undefined 表示仍有不同规格，需要文件名或人工消歧。
 */
export function mainAudioTrack(tracks: AudioTrack[], options: { defaults?: boolean } = {}):
  { index: number; evidence: 'main_track' | 'container' | 'uniform_tracks' } | undefined {
  const main = tracks.filter(track => !track.commentary)
  if (main.length === 1 && main.length < tracks.length) return { index: main[0]!.index, evidence: 'main_track' }
  if (main.length < 2) return undefined

  const defaults = options.defaults === false ? [] : main.filter(track => track.default)
  if (defaults.length === 1) return { index: defaults[0]!.index, evidence: 'container' }
  if (!uniform(main)) return undefined

  return { index: (main.find(track => track.default) ?? main[0])!.index, evidence: 'uniform_tracks' }
}

/** 由候选音轨生成确认结果，保留候选清单便于诊断与后续人工改选。 */
function confirmed(track: AudioTrack, evidence: Audio['evidence'], tracks: AudioTrack[]): Audio {
  return {
    status: 'confirmed', index: track.index, evidence,
    ...(track.codec ? { codec: track.codec } : {}), ...(track.channels ? { channels: track.channels } : {}),
    ...(track.atmos ? { atmos: true } : {}), tracks,
  }
}

/**
 * 文件名声明了音轨（如 DDP2.0）时，从歧义候选中筛出编码（及写明的声道）相符的主轨；
 * 命中轨去重后只剩一种规格才确认，否则返回 undefined 留给人工。
 */
export function filenameAudioMatch(media: MediaSpecs, declared: { audio?: string; channels?: number }): MediaSpecs | undefined {
  const tracks = media.audio?.status === 'ambiguous' ? media.audio.tracks : undefined
  if (!tracks?.length || !declared.audio) return undefined

  const hits = tracks.filter(track => !track.commentary && audioCodecCode(track.codec) === declared.audio
    && (!declared.channels || track.channels === declared.channels))
  if (!uniform(hits)) return undefined

  return { ...media, audio: confirmed(hits.find(track => track.default) ?? hits[0]!, 'filename_match', tracks) }
}

/** 人工指定主音轨：只接受探测记录里存在且规格完整的轨道；不合法时返回 undefined。 */
export function selectAudioTrack(media: MediaSpecs, index: number): MediaSpecs | undefined {
  const tracks = media.audio?.tracks
  const track = tracks?.find(item => item.index === index)
  if (!tracks || !track || !audioSpecKey(track)) return undefined

  return { ...media, audio: confirmed(track, 'user_selected', tracks) }
}

/** 声道数的发布写法；表外数量写成「N 声道」。 */
export const audioChannelLabel = (count: number) =>
  ({ 1: '1.0', 2: '2.0', 6: '5.1', 8: '7.1' } as Record<number, string>)[count] ?? `${count} 声道`

/** 单条音轨的可读规格，如 `DDP 2.0`、`TrueHD 7.1 Atmos`。 */
export function audioTrackSpec(track: Pick<AudioTrack, 'codec' | 'channels' | 'atmos'>): string {
  return [audioCodecLabel(track.codec) ?? track.codec?.toUpperCase() ?? '未知编码',
    track.channels ? audioChannelLabel(track.channels) : '', track.atmos ? 'Atmos' : ''].filter(Boolean).join(' ')
}

/** 候选清单展示：`#1 DDP 2.0 zh`，辅助轨标注「解说」。序号从 1 起，与播放器一致。 */
export function audioTrackLabel(track: AudioTrack): string {
  return [`#${track.index + 1}`, audioTrackSpec(track), track.language ?? '', track.commentary ? '解说' : ''].filter(Boolean).join(' ')
}
