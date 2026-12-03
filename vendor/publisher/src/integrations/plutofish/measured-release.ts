/** 本地成品自动归类：分辨率优先采用文件名，缺失时回退实测；其他规格保守比较。 */
import { basename, extname } from 'node:path'
import type { AudioTrack, MediaSpecs } from '../../lib/actual-version'
import { audioChannelLabel as channelLabel, audioSpecKey, audioTrackLabel, filenameAudioMatch } from '../../lib/audio-tracks'
import { mediaFilenameTags, tierHeight } from '../../lib/name'
import { audioCodecLabel, videoCodecLabel } from '../../lib/media-codec'
import type { ReleaseOption } from './release-selection'

import { audioCodec, dtsLabel, videoCodec, normalizeRange as range, parseReleaseSpecs as parse, releaseSource, sourceReviewReason, matchingReleases, type ReleaseSource } from './release-specs'

/** 自动归类结果；reason 为空表示已唯一匹配。 */
export type MeasuredReleaseMatch = {
  matchedId?: string; canCreate?: boolean; reason: string
  /** 多音轨无法消歧时可供人工指定的主音轨候选（规格完整的轨道）。 */
  audioChoices?: AudioTrack[]
  /** 同时缺少来源平台或类型时的原因；与音轨歧义一并给出，避免解决一项后再被另一项打断。 */
  sourceReason?: string
}

/** 多音轨歧义时，文件名声明的音轨若能唯一对上一种实测规格，就按该规格确认；否则原样返回。 */
export function resolveMeasuredAudio(media: MediaSpecs, path: string): MediaSpecs {
  if (media.audio?.status !== 'ambiguous') return media
  const file = parse(basename(path, extname(path)), tierHeight(media.width ?? 0, media.height ?? 0))
  return (file && filenameAudioMatch(media, { audio: file.audio, channels: file.channels })) || media
}

/** 不凭一个相似文件名或单个候选推断版本；未知音轨、缺失来源和重名版本需要人工选择。 */
export function matchMeasuredRelease(items: ReleaseOption[], measured: MediaSpecs, path: string, preset: ReleaseSource = {}): MeasuredReleaseMatch {
  const media = resolveMeasuredAudio(measured, path)
  const height = tierHeight(media.width ?? 0, media.height ?? 0), codec = videoCodec(media.codec ?? ''), dynamic = range(media.dynamicRange ?? '')
  const stem = basename(path, extname(path))
  if (media.status !== 'probed') return { reason: '未能读取媒体信息，请检查文件或刷新重试' }
  // 逐项写明缺什么，不再统称「媒体规格不完整」。
  const missing: string[] = []
  if (!height) missing.push('分辨率')
  if (!codec) missing.push('视频编码')
  if (!dynamic) missing.push('动态范围（文件缺少色彩标记）')
  if (!Number.isFinite(media.fps) || !media.fps || media.fps <= 0) missing.push('帧率')
  if (!media.audio) missing.push('音轨信息')
  if (missing.length || !media.audio) return { reason: `媒体信息缺少${missing.join('、')}，请确认规格或选择版本` }
  if (media.audio.status === 'ambiguous') {
    const tracks = media.audio.tracks ?? []
    const choices = tracks.filter(track => audioSpecKey(track))
    const sourceReason = sourceReviewReason(releaseSource(stem, preset))
    return {
      reason: tracks.length ? `检测到 ${tracks.length} 条音轨，规格不同且无唯一默认轨（${tracks.map(audioTrackLabel).join(' / ')}），请选择主音轨或目标版本`
        : '无法确定主音轨，请刷新重新检测或选择版本',
      ...(choices.length ? { audioChoices: choices } : {}), ...(sourceReason ? { sourceReason } : {}),
    }
  }
  const file = parse(stem, height)
  const measuredAudio = media.audio.status === 'confirmed' ? audioCodec(media.audio.codec ?? '') : undefined
  const fps = Math.round(media.fps ?? 0)
  if (media.audio.status === 'confirmed' && (!measuredAudio || !media.audio.channels)) return { reason: '音轨规格无法确定，请选择版本' }
  // 逐项写明矛盾，上传者不必对照 MediaInfo 猜是哪一项。
  const conflicts: string[] = []
  const noAudio = media.audio.status === 'none' && !!(file?.audio || file?.channels)
  if (file?.codec && file.codec !== codec) conflicts.push(`视频编码：文件名写 ${videoCodecLabel(file.codec)}，实测 ${videoCodecLabel(codec)}`)
  if (file?.range && file.range !== dynamic && !(file.rangeTag === 'HDR' && dynamic === 'HLG')) conflicts.push(`动态范围：文件名写 ${file.rangeTag}，实测 ${dynamic}`)
  if (noAudio && file) conflicts.push(`音轨：文件名写 ${[file.audio ? audioCodecLabel(file.audio) : '', file.channels ? channelLabel(file.channels) : ''].filter(Boolean).join(' ')}，实测没有音轨`)
  else {
    if (file?.audio && file.audio !== measuredAudio) conflicts.push(`音轨：文件名写 ${audioCodecLabel(file.audio)}，实测 ${audioCodecLabel(media.audio.codec)}`)
    if (file?.channels && file.channels !== media.audio.channels) conflicts.push(`声道：文件名写 ${channelLabel(file.channels)}，实测 ${channelLabel(media.audio.channels!)}`)
  }
  if (file?.fps && file.fps !== fps) conflicts.push(`帧率：文件名写 ${file.fps}fps，实测 ${fps}fps`)
  if (conflicts.length) return { reason: `文件名与实际媒体规格不符（${conflicts.join('；')}），${noAudio ? '请检查文件' : '请确认版本'}` }
  const reason = sourceReviewReason(releaseSource(stem, preset))
  if (reason) return { reason }
  const matches = matchingReleases(items, buildVersion(media, path, undefined, preset).name)
  return matches.length === 1 ? { matchedId: matches[0]!.id, reason: '' }
    : { canCreate: matches.length === 0, reason: matches.length > 1 ? '多个版本规格相同，请选择一次' : '未匹配到已有版本' }
}

/** 自动新建保留文件名分辨率、来源、特殊标签及制作组，其他音视频规格采用实测；分集名不进入版本。 */
export function measuredReleaseVersion(media: MediaSpecs, path: string, season?: number, preset: ReleaseSource = {}) {
  const checked = matchMeasuredRelease([], media, path, preset)
  if (!checked.canCreate) throw new Error(checked.reason)
  return buildVersion(resolveMeasuredAudio(media, path), path, season, preset)
}

/**
 * 运营确认「以实测为准」时的新建版本草稿：要求视频规格完整、主音轨已确定、来源齐全，
 * 不再比对文件名与实测的差异（版本名里的音视频规格一律取实测）。条件不满足时返回 undefined。
 * 调用方仍须确认作品下没有同规格或同名版本，不能借此绕过已有版本另建。
 */
export function measuredVersionDraft(measured: MediaSpecs, path: string, season?: number, preset: ReleaseSource = {}) {
  const media = resolveMeasuredAudio(measured, path)
  const height = tierHeight(media.width ?? 0, media.height ?? 0)
  if (media.status !== 'probed' || !height || !videoCodec(media.codec ?? '') || !range(media.dynamicRange ?? '')
    || !Number.isFinite(media.fps) || !media.fps || media.fps <= 0) return undefined
  if (!media.audio || media.audio.status === 'ambiguous') return undefined
  if (media.audio.status === 'confirmed' && (!audioCodec(media.audio.codec ?? '') || !media.audio.channels)) return undefined
  if (sourceReviewReason(releaseSource(basename(path, extname(path)), preset))) return undefined
  return buildVersion(media, path, season, preset)
}

function buildVersion(media: MediaSpecs, path: string, season?: number, preset: ReleaseSource = {}) {
  const file = parse(basename(path, extname(path)), tierHeight(media.width ?? 0, media.height ?? 0))
  const source = releaseSource(basename(path, extname(path)), preset)
  // 隔行扫描（480i、1080i）只能从文件名得知，按原写法保留。
  const resolution = `${file?.height ?? tierHeight(media.width ?? 0, media.height ?? 0)}${file?.scan ?? 'p'}`
  const dynamicRange = range(media.dynamicRange!)!
  // 实测只知道 DTS，文件名写明的 DTS-HD MA 等子格式保留在音轨标签里；实测为 DTS:X 时以实测为准。
  const variant = file?.audio === 'DTS' && media.audio?.codec?.toLowerCase() !== 'dtsx' ? file.audioVariant : undefined
  const tags = mediaFilenameTags(media).map(tag => variant && /^DTS(?=\.|$)/.test(tag) ? dtsLabel(variant) + tag.slice(3) : tag)
  const fps = Math.round(media.fps!)
  if (fps < 48 && file?.fps) tags.splice(1, 0, `${fps}fps`)
  const parts = [
    season === undefined ? '' : `S${String(season).padStart(2, '0')}`,
    resolution, source.platform, source.type,
    ...(file?.extras.split('.').filter(tag => tag !== file.type && tag !== 'ATMOS') ?? []),
    ...tags,
    file?.extras.split('.').includes('ATMOS') && !media.audio?.atmos ? 'Atmos' : '',
  ]
  return { name: parts.filter(Boolean).join('.') + (file?.group ? `-${file.group}` : ''), resolution, dynamicRange }
}
