import type { ReleaseSource } from '../../vendor/publisher/src/integrations/plutofish/release-specs'
import type { RetentionProgress } from '../../vendor/publisher/src/integrations/plutofish/publication-types'
import type { UploadTransfer } from '../../vendor/publisher/src/integrations/plutofish/upload-traffic'
export type { ReleaseSource }
/** IPC 只传业务快照，凭据及上传临时密钥不出主进程。 */
export type Source = { id: string; alias: string; name: string; provider?: string; enabled?: boolean }
export type Identity = {
  id: string; name: string; kind: 'publisher'; sourceAccount: Source; sourceAccounts?: Source[]
  categories?: Array<{ value: string; label: string }>
  capabilities?: { uploadClientGrouping: boolean }
}
export type Connection = { url: string; hasKey: boolean; status: string; error: string; identity: Identity | null; uploadNotice?: string; reconnect?: { attempt: number; nextAt: number } }
export type LocalRetentionSettings = { enabled: boolean; minutes: number }
export type Binding = {
  url: string; publisherId: string; sourceAccount: { id: string; alias: string }
}
export type Work = { mediaType: 'movie' | 'tv'; tmdbId: string; category: string }
export type WorkOption = { tmdbId: string; title: string; originalTitle: string; year?: number }
/** 作品识别只产生草稿；文件季号在已确认作品内单独识别。 */
export type { CategoryMatch, RecognizedWork, Recognition } from '../../vendor/publisher/src/integrations/plutofish/recognition-types'
import type { Recognition } from '../../vendor/publisher/src/integrations/plutofish/recognition-types'
export type RecognitionSample = { directoryName: string; fileName: string | null; truncated: boolean }
export type WorkSearch = { sourceAccountId: string; mediaType: Work['mediaType']; query: string; page: number }
export type WorkPage = { items: WorkOption[]; page: number; totalPages: number; total: number }
/** episodes：已就绪正片的集号（新版服务端返回），历史文件据此只补版本里缺的集。 */
export type Release = { id: string; name: string; resolution: string; dynamicRange: string; status: string; latestEpisode?: number; episodes?: number[] }
export type WatchInput = {
  /** 省略时为持续监控；一次性任务只处理创建时的文件清单。 */
  mode?: 'watch' | 'once'
  /** 一次性文件选择；省略时扫描整个目录，提供时只处理所选文件。 */
  selectedFiles?: string[]
  cleanup?: LocalRetentionSettings
  path: string; title: string; sourceAccountId: string; work: Work; seasonNumber?: number
  /** 与首个目录共用发布配置；旧记录省略时仍为单目录，不限制目录数量。 */
  additionalPaths?: string[]
  releaseId: string; directoryId: string; directoryPath: string
  /** 手动创建的界面记忆；不参与上传解析，也不会自动创建或恢复目录。 */
  directoryCreation?: DirectoryCreation
  /** 旧记录省略时保持固定版本，新增目录默认可选自动归类。 */
  versionMode?: 'fixed' | 'auto'
  sourcePreset?: ReleaseSource
  includeExisting: boolean; stableSeconds: number
}
export type DirectoryCreation = {
  sourceAccountId: string; mediaType: Work['mediaType']; tmdbId: string; seasonNumber?: number
  parentId: string; parentPath: string; directoryId: string; directoryPath: string; workDirectoryId: string; workDirectoryPath: string
}
export type WatchRoot = WatchInput & {
  batch?: OneTimeBatch
  id: string; binding: Binding; releaseName: string; releaseVersion?: { name: string; resolution: string; dynamicRange: string }; enabled: boolean
  initialized: boolean; createdAt: string; lastScan?: string; error?: string
  /** 每个本地目录分别保存首次扫描基线；旧记录从 initialized 继承。 */
  initializedPaths?: string[]
  /** 上次按 PlutoFish 版本进度核对首次扫描忽略的历史文件的时间 */
  progressAt?: number
}
export type Signature = { size: number; mtimeMs: number; ctimeMs: number; ino: number; dev: number }
export type FolderEntry = { path: string; kind: 'file' | 'directory'; signature: Signature; birthtimeMs: number }
export type OneTimeBatch = {
  files: string[]; entries?: FolderEntry[]
  /** 已取消文件释放路径占用；保留原清单及历史，不再扫描或清理这些文件。 */
  releasedFiles?: string[]
  completedAt?: number; deleteAt?: number; deletingAt?: number; deletedAt?: number; cleanupError?: string
}
export type Observation = {
  signature: Signature; stableSince: number; jobId?: string; ignored?: boolean
}
export type JobStatus = 'waiting' | 'queued' | 'preparing' | 'review' | 'processing' | 'uploading' | 'paused' | 'failed' | 'completed' | 'duplicate' | 'cancelled'
/** 正片轨道快照：上传时用本机 ffprobe 读出，资源登记完成后补报给 PlutoFish，生成「特效字幕」「国语」等版本标签。 */
export type MediaTracks = {
  audio: Array<{ codec: string; profile?: string; channels?: number; language?: string; title?: string; default: boolean }>
  subtitles: Array<{ codec: string; language?: string; title?: string; default: boolean; forced: boolean }>
}
/** 轨道补报状态：pending 等待补报（nextAt 前不重试），done 已写入，skipped 本次运行不再尝试（下次启动再给一次机会）。 */
export type MediaReport = { state: 'pending' | 'done' | 'skipped'; attempts: number; nextAt?: number }

export type WatchJob = {
  id: string; watchId: string; path: string; relativePath: string; signature: Signature
  /** 编辑目录后，已开始发布的任务继续沿用原路径和发布归属。 */
  watchSnapshot?: WatchRoot
  status: JobStatus; createdAt: string; updatedAt: string; episodeNumber?: number
  /** 文件的发布季；省略的旧任务沿用目录季号，已登记文件不重新识别。 */
  seasonNumber?: number; seasonConfirmed?: boolean; seasonReview?: string
  fileKey?: string; sha1?: string; percent: number; phase?: string; error: string
  /** 已脱敏的失败阶段与服务错误标识，不包含请求正文、凭据或上传地址。 */
  errorDetails?: import('../../vendor/publisher/src/integrations/plutofish/retry').FailureDetails
  uploadedBytes?: number; transfer?: UploadTransfer
  /** 跨目录和重命名的内容归属；不使用本地路径或监控目录 ID。 */
  targetKey?: string; duplicateOf?: string; reused?: boolean
  /** 失败次数与下次重试时间落盘；主动暂停、取消或文件改变不会自动入队。 */
  retry?: { attempt: number; nextAt?: number; failureId?: string }
  /** 恢复前校验失败时保留原因，旧发布快照不能覆盖它或重新放行任务。 */
  preparationError?: string
  synced?: boolean
  ed2k?: { state: 'queued' | 'running' | 'done' | 'failed'; pct: number; link: string; message?: string }
  ed2kSaved?: boolean
  retention?: RetentionProgress
  /** 每个文件的版本持久化；未登记的旧版跨季缓存须确认归属后重新选择。 */
  release?: {
    id?: string; name: string
    /** 待创建版本使用稳定键；服务端登记时创建，后续集数复用同一绑定。 */
    key?: string; version?: { name: string; resolution: string; dynamicRange: string }
    /** 运营在任务卡片确认「按实测规格新建」；跳过文件名与实测的比对，仍拒绝同名或已下架绑定。 */
    measuredConfirmed?: boolean
  }
  sourceOverride?: ReleaseSource
  /** 人工指定的主音轨（第几条音轨，从 0 起）；文件改变或候选不再存在时作废。 */
  audioTrackOverride?: number
  versionReview?: VersionReview
  /** 用户暂停与目录暂停分开，恢复目录不会恢复用户主动暂停的任务。 */
  manuallyPaused?: boolean; changed?: boolean
  /** 探测时读出的轨道，补报成功后删除；历史任务没有时由补报流程按原文件重新探测。 */
  tracks?: MediaTracks; media?: MediaReport
}
/**
 * 自动归类无法继续时的待确认项。音轨、来源与版本选择同屏给出，一次确认全部解决；
 * suggestedVersion 仅在作品下没有同规格或同名版本时提供，避免借新建另拆版本。
 */
export type VersionReview = {
  reason: string; detected: string; choices: Release[]; source?: ReleaseSource; sourceRequired?: boolean
  audioChoices?: Array<{ index: number; label: string }>
  suggestedVersion?: { name: string; resolution: string; dynamicRange: string }
  /** 续集护栏推荐归入的最接近版本（差异最少、更新最新）。 */
  recommendedId?: string
  /** 选择已有版本时同时绑定的自动发布标识，同规格后续集据此自动归入同一版本。 */
  followKey?: string
  /** 登记被服务端续集闸门拦下：文件已上传，只需改投版本后重试登记。 */
  reportGuard?: boolean
  /** reportGuard 的候选版本已读取。 */
  loaded?: boolean
}
export type DiskState = {
  schemaVersion: 1; watches: WatchRoot[]; jobs: WatchJob[]
  observations: Record<string, Record<string, Observation>>
  uploadsPaused: boolean; ffprobe: string; retention: LocalRetentionSettings
}
export type Snapshot = {
  connection: Connection; watches: WatchRoot[]; jobs: WatchJob[]
  uploadsPaused: boolean; ffprobe: string; ffprobeAvailable: boolean; fatalError: string; retention: LocalRetentionSettings
}
/** 应用更新：mode 为 install 时下载后自动退出安装，open 打开安装包由用户替换，page 只能前往下载页。 */
export type UpdateState = {
  current: string; enabled: boolean; checking: boolean; checkedAt?: number; checkError?: string
  release?: { version: string; publishedAt: string; notes: string; page: string; size: number; mode: 'install' | 'open' | 'page' }
  /** 本次运行中用户选择了暂不更新；重新启动或发现更新的版本时再次提示。 */
  dismissed: boolean
  download?: { status: 'downloading' | 'ready' | 'installing' | 'failed'; received: number; total: number; error?: string }
}
export type DirectoryPage = {
  sourceAccountId: string; path: Array<{ id: string; name: string }>
  items: Array<{ id: string; name: string }>; nextCursor: string
}
export interface WatchAPI {
  snapshot(): Promise<Snapshot>
  connect(input: { url: string; key: string }): Promise<void>
  chooseDirectory(): Promise<string | null>
  chooseFiles(): Promise<{ path: string; files: string[] } | null>
  chooseProbe(): Promise<string | null>
  searchWorks(input: WorkSearch): Promise<WorkPage>
  recognitionSample(path: string): Promise<RecognitionSample>
  recognizeFile(input: { sourceAccountId: string; fileName: string }): Promise<Recognition>
  releases(input: Omit<WatchInput, 'path' | 'includeExisting' | 'stableSeconds' | 'releaseId'>): Promise<Release[]>
  directories(input: { sourceAccountId: string; directoryId: string; cursor?: string }): Promise<DirectoryPage>
  createDirectories(input: { sourceAccountId: string; directoryId: string; segments: string[] }): Promise<DirectoryPage>
  add(input: WatchInput): Promise<void>
  updateWatch(input: { id: string; watch: WatchInput }): Promise<void>
  setSourcePreset(input: { id: string; source: ReleaseSource }): Promise<void>
  setRetention(input: LocalRetentionSettings): Promise<void>
  cancelCleanup(id: string): Promise<void>
  toggleWatch(id: string): Promise<void>
  removeWatch(id: string): Promise<void>
  scan(): Promise<void>
  backfill(id: string): Promise<number>
  pauseAll(): Promise<void>
  /** selectAudio 可同时带 source，一次解决多音轨与来源；createVersion 按卡片展示的实测规格新建版本。 */
  job(input: { id: string; action: 'pause' | 'resume' | 'cancel' | 'confirm' | 'selectVersion' | 'refreshVersion' | 'confirmSource' | 'selectAudio' | 'createVersion'; episodeNumber?: number; seasonNumber?: number; releaseId?: string; source?: ReleaseSource; audioIndex?: number }): Promise<void>
  reveal(id: string): Promise<void>
  onChange(callback: (state: Snapshot) => void): () => void
  update: {
    state(): Promise<UpdateState>
    check(): Promise<UpdateState>
    download(): Promise<void>
    cancel(): Promise<void>
    dismiss(): Promise<void>
    reopen(): Promise<void>
    install(): Promise<void>
    openPage(): Promise<void>
    onChange(callback: (state: UpdateState) => void): () => void
  }
}
