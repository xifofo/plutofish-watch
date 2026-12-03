/**
 * 续集防拆版：剧集第 2 集起没有唯一命中已有版本时，找出同季同画质、来源不冲突的相近版本并说明差异，
 * 交给用户确认「归入已有版本」或「新建独立版本」，不再静默新建。规则与服务端续集闸门一致。
 */
import type { ReleaseOption } from './release-selection'
import { normalizeRange, parseReleaseSpecs } from './release-specs'

type Version = { name: string; resolution: string; dynamicRange: string }
export type SequelCandidate = { release: ReleaseOption; differences: string[] }

const height = (resolution: string) => Number(/^(\d{3,4})[pi]$/i.exec(resolution.trim())?.[1] ?? 0)
const range = (value: string) => normalizeRange(value.trim()) ?? value.trim().toUpperCase()
const edition = (name: string) => /(?:^|[^a-z0-9])diy(?:$|[^a-z0-9])|改轨|改軌/i.test(name) ? 'diy'
  : /(?:^|[^a-z0-9])remux(?:$|[^a-z0-9])/i.test(name) ? 'remux' : 'standard'
// 单独的 WEB 只是来源写法，不是平台；与服务端一致按平台未知处理。
const platformOf = (specs: ReturnType<typeof parseReleaseSpecs>) => specs?.platform && specs.platform !== 'WEB' ? specs.platform : undefined
const channelLabel = (count?: number) => count ? ({ 1: '1.0', 2: '2.0', 6: '5.1', 8: '7.1' } as Record<number, string>)[count] ?? `${count}CH` : ''

/** 只有剧集第 2 集起需要续集护栏；第 1 集、特别篇与电影照常新建。 */
export function sequelEpisode(mediaType: 'movie' | 'tv', episode?: number): boolean {
  return mediaType === 'tv' && episode !== undefined && episode > 1
}

type Specs = NonNullable<ReturnType<typeof parseReleaseSpecs>>

function differences(mine: Specs | null, theirs: Specs | null): string[] {
  const fields: Array<[string, (specs: Specs | null) => string]> = [
    ['编码', specs => specs?.codec?.toUpperCase() ?? ''],
    // 常规帧率（低于 48）不写进版本名也不算差异，与服务端规格指纹一致。
    ['帧率', specs => specs?.fps && specs.fps >= 48 ? `${specs.fps}fps` : ''],
    ['音轨', specs => [specs?.audio?.toUpperCase(), channelLabel(specs?.channels)].filter(Boolean).join(' ')],
    ['平台', specs => specs?.platform ?? ''],
    ['来源', specs => specs?.type ?? ''],
    ['其他标记', specs => specs?.extras ?? ''],
    ['制作组', specs => specs?.group.toUpperCase() ?? ''],
  ]
  const out: string[] = []
  for (const [label, read] of fields) {
    const a = read(mine), b = read(theirs)
    if (a !== b) out.push(`${label} ${a || '未标注'} / 已有 ${b || '未标注'}`)
  }
  return out
}

/** 同季同分辨率、动态范围、发行规格且来源不冲突的未下架版本，差异最少、更新最新的排在前面。 */
export function sequelCandidates(items: ReleaseOption[], version: Version): SequelCandidate[] {
  const mine = parseReleaseSpecs(version.name, height(version.resolution) || undefined)
  const out: SequelCandidate[] = []
  for (const row of items) {
    if (row.status === 'unpublished' || height(row.resolution) !== height(version.resolution)
      || range(row.dynamicRange) !== range(version.dynamicRange) || edition(row.name) !== edition(version.name)) continue
    const theirs = parseReleaseSpecs(row.name, height(row.resolution) || undefined)
    // 平台明确不同是独立版本；平台不明时再看制作组，制作组明确不同同样视为独立版本。
    const platforms = [platformOf(mine), platformOf(theirs)]
    if (platforms[0] && platforms[1]) {
      if (platforms[0] !== platforms[1]) continue
    } else if (mine?.group && theirs?.group && mine.group.toUpperCase() !== theirs.group.toUpperCase()) continue
    out.push({ release: row, differences: differences(mine, theirs) })
  }
  return out.sort((a, b) => a.differences.length - b.differences.length || (b.release.latestEpisode ?? -1) - (a.release.latestEpisode ?? -1))
}

/** 给用户看的拦截原因：最接近的已有版本、更新进度与逐项差异。 */
export function sequelGuardReason(episode: number, candidates: SequelCandidate[]): string {
  const [closest] = candidates
  if (!closest) return ''
  const progress = closest.release.latestEpisode !== undefined ? `更新至第 ${closest.release.latestEpisode} 集` : '尚无已就绪的集'
  const diff = closest.differences.length ? `；差异：${closest.differences.join('，')}` : ''
  const more = candidates.length > 1 ? `等 ${candidates.length} 个版本` : ''
  return `第 ${episode} 集未匹配到已有版本，同季已有相近版本「${closest.release.name}」${more}（${progress}${diff}）。为避免同一季拆成两个版本，请归入已有版本，或确认新建独立版本`
}
