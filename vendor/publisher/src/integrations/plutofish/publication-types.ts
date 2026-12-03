/** 本地发布草稿；尚未上传或上报，不包含任何密钥和播放地址。 */
import type { ReleaseSelection } from './release-selection.ts'
import type { CompletedMedia } from '../../lib/actual-version.ts'
import type { UploadTransfer } from './upload-traffic.ts'
import { uploadBytes, uploadRemaining } from './upload-display'

/** 手动建目录的本地选择记录；不参与上传调度，也不触发自动创建或改名。 */
export type DirectoryCreation = { parentId: string; parentPath: string; targetId: string; workKey: string; workDirectoryId?: string; workDirectoryPath?: string }

export type PublicationInput = {
  category: string
  /** 本次上传账号；省略时使用作品偏好或发布端默认账号。 */
  sourceAccountId?: string
  releaseSelection?: ReleaseSelection
  directoryId?: string
  directoryPath?: string
  directoryCreation?: DirectoryCreation
  /** 用户明确修正的集号，按平台视频 ID 关联，允许特别篇 0。 */
  episodeNumbers?: Record<string, number>
}

/** 本地计算进度；done 只代表链接已生成，不代表云下载已经可用。 */
export type ED2KProgress = { state: 'queued' | 'running' | 'done' | 'failed'; pct: number; link: string; message?: string }

/** 本地清理快照与 ED2K 计算进度分开；服务器保存确认不代表云下载可用。 */
export type RetentionProgress = {
  state: 'waiting_publish' | 'waiting_ed2k' | 'waiting_save' | 'retained' | 'due' | 'busy' | 'changed' | 'failed' | 'disabled' | 'policy_error' | 'deleted'
  ed2kSaved: boolean
  deleteAt?: number
}

export type PublicationDraft = {
  schemaVersion: 1
  binding: { url: string; publisherId: string; sourceAccount: { id: string; alias: string } | null }
  releaseKey: string
  /** 显式选择的版本随任务持久化，重启和重试不重新匹配。 */
  existingReleaseId?: string
  /** 用户明确选择「新建独立版本」；登记时告知服务端跳过续集防拆版检查，规格一致的已有版本仍会复用。 */
  forceNew?: boolean
  /** 本地成品确认的新版本规格；随发布任务保存，重试不重新从文件名推断。 */
  version?: { name: string; resolution: string; dynamicRange: string }
  fileKey: string
  workTarget: { mediaType: 'movie' | 'tv'; tmdbId?: string; category: string; sourceProvider?: string; sourceWorkId?: string; title?: string; posterUrl?: string; overview?: string }
  directoryId?: string
  /** 选择时的展示路径；上传始终使用固定目录 ID。 */
  directoryPath?: string
  progress?: { stage: string; phase?: 'probing' | 'hashing' | 'uploading' | 'verifying' | 'reporting'; awaitingManual?: boolean; autoUploadBlocked?: boolean; canRelink?: boolean; downloadPercent: number; uploadPercent: number; uploadedBytes: number; sizeBytes?: number; error: string; errorDetails?: import('./retry').FailureDetails; synced: boolean; transfer?: UploadTransfer; failure?: { id: string; retryable: boolean; retryAfterMs?: number } }
  ed2k?: ED2KProgress
  retention?: RetentionProgress
  categoryLabel: string
  /** 固定平台标签和制作组，用于版本命名及简短文件名的回退。旧队列可省略。 */
  naming?: { source: string; group: string }
  title: string
  seasonNumber?: number
  episodeNumber?: number
  episodeTitle?: string
  kind: 'video'
  output: string
  measured?: CompletedMedia
  updatedAt: string
}

export function publicationMissing(draft: PublicationDraft): string[] {
  return [!draft.binding.sourceAccount && '绑定源账号', !draft.workTarget.tmdbId && !draft.workTarget.sourceWorkId && '平台作品 ID', !draft.workTarget.category && '资源分类'].filter(Boolean) as string[]
}

/** 上传前必须有成品的真实规格和大小；缺失或失败的旧记录允许从本地补检。 */
export function publicationMediaReady(measured?: CompletedMedia): measured is CompletedMedia {
  const media = measured?.media
  return media?.status === 'probed' && Number.isSafeInteger(media.width) && media.width! > 0
    && Number.isSafeInteger(media.height) && media.height! > 0 && !!media.codec?.trim()
    && Number.isSafeInteger(measured?.file.size) && measured!.file.size > 0
}

export function publicationStage(draft: PublicationDraft): string {
  const missing = publicationMissing(draft)
  if (missing.length) return `待补全${missing.join('、')}`
  const p = draft.progress
  if (!p) return draft.output ? '等待上传' : '等待下载'
  if (p.awaitingManual) return '等待手动上传'
  if (p.phase === 'probing') return '检测媒体规格'
  if (p.stage === 'processing' && draft.output) return p.phase === 'hashing' ? '计算文件校验' : '等待上传'
  if (p.stage === 'uploading') return ({ hashing: '计算文件校验', uploading: '上传中', verifying: '核验网盘文件', reporting: '登记资源' })[p.phase ?? 'uploading']
  return ({ queued: '等待下载', downloading: '下载中', processing: '成品处理中', paused: '上传已暂停', failed: '上传失败', cancelled: '上传已取消', completed: '上传完成' } as Record<string, string>)[p.stage] ?? p.stage
}

/** 准备状态与下载状态独立；prepared 只表示本地信息齐全。 */
export function publicationStatus(draft?: PublicationDraft): string {
  if (!draft) return '未登记发布信息'
  const missing = publicationMissing(draft)
  if (missing.length) return `待补全：${missing.join('、')}`
  if (draft.progress) {
    const p = draft.progress
    if (p.awaitingManual) return '此任务等待手动上传'
    const labels: Record<string, string> = { queued: '等待下载', downloading: '下载中', processing: '成品处理中', hashing: '计算文件校验', uploading: '上传中', paused: '发布已暂停', failed: '发布失败', cancelled: '发布已取消', completed: '已上报资源目录' }
    const transfer = p.stage === 'uploading' && p.phase === 'uploading' ? p.transfer : undefined
    const percent = transfer && p.sizeBytes ? Math.min(100, transfer.sentBytes / p.sizeBytes * 100) : p.uploadPercent
    const speed = transfer ? ` · ${uploadBytes(transfer.bytesPerSecond)}/s · 已发送 ${uploadBytes(transfer.sentBytes)} / ${uploadBytes(p.sizeBytes ?? 0)} · 剩余${uploadRemaining(transfer.etaSeconds)}` : ''
    return `${p.phase === 'probing' ? '检测媒体规格' : p.phase === 'hashing' ? '计算文件校验' : labels[p.stage] ?? p.stage}${p.stage === 'uploading' ? ` ${percent.toFixed(1)}%` : ''}${speed}${p.error ? ` · ${p.error}` : p.synced ? '' : ' · 等待同步'}`
  }
  if (!draft.output) return '待下载完成检测'
  if (!publicationMediaReady(draft.measured)) return '媒体规格待检查'
  return '发布信息已准备'
}
