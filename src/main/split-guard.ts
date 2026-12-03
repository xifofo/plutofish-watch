/**
 * 续集防拆版：剧集第 2 集起没有唯一命中已有版本时不静默新建，转人工确认归入或新建；
 * 服务端续集闸门（409 PUBLISHER_SEQUEL_SPLIT_GUARD）拦下的登记同样回到选版，网盘文件不重传。
 */
import { sequelCandidates, sequelEpisode, sequelGuardReason } from '../../vendor/publisher/src/integrations/plutofish/sequel-guard'
import type { ReleaseOption } from '../../vendor/publisher/src/integrations/plutofish/release-selection'
import type { PublicationDraft } from '../../vendor/publisher/src/integrations/plutofish/publication-types'
import { actualVersionSummary } from '../../vendor/publisher/src/lib/actual-version'
import type { Release, VersionReview, WatchJob, WatchRoot } from '../shared/model'

export const sequelGuardCode = 'PUBLISHER_SEQUEL_SPLIT_GUARD'
type Version = { name: string; resolution: string; dynamicRange: string }

const options = (choices: Release[]): ReleaseOption[] =>
  choices.map(row => ({ ...row, status: row.status === 'draft' || row.status === 'unpublished' ? row.status : 'published' }))

/** 准备上传时的续集护栏：返回拦截原因与推荐归入的最接近版本；无需拦截时返回 undefined。 */
export function sequelReview(root: WatchRoot, job: WatchJob, version: Version | undefined, choices: Release[]): Pick<VersionReview, 'reason' | 'recommendedId'> | undefined {
  if (!version || !sequelEpisode(root.work.mediaType, job.episodeNumber)) return undefined
  const candidates = sequelCandidates(options(choices), version)
  if (!candidates.length) return undefined
  return { reason: sequelGuardReason(job.episodeNumber!, candidates), recommendedId: candidates[0]!.release.id }
}

/** 登记被服务端续集闸门拦下：保留已上传文件，候选版本由下一节拍补齐。 */
export function reportGuardReview(job: WatchJob, draft: PublicationDraft): VersionReview {
  return {
    reason: job.error || '同季已有相近版本，为避免同一季拆成多个版本已暂停登记；请选择归入已有版本，或确认新建独立版本',
    detected: draft.measured ? actualVersionSummary(draft.measured) : '', choices: [], reportGuard: true,
    ...(draft.version && !draft.existingReleaseId ? { suggestedVersion: { ...draft.version } } : {}),
  }
}

/** 补齐闸门复核的候选：推荐差异最少的版本，原因换成逐项差异。 */
export function loadedGuardReview(review: VersionReview, job: WatchJob, choices: Release[]): VersionReview {
  const version = job.release?.version
  const candidates = version && job.episodeNumber !== undefined ? sequelCandidates(options(choices), version) : []
  return {
    ...review, choices, loaded: true,
    ...(candidates[0] ? { reason: sequelGuardReason(job.episodeNumber!, candidates), recommendedId: candidates[0].release.id } : {}),
  }
}
