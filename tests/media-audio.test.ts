/** MPEG 音轨回归：本机 ffmpeg 生成 MP2/MP3 成品，经监控器自己的 ffprobe 检测后应能自动归类，不进入人工确认。 */
import { afterEach, expect, test } from 'bun:test'
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { findProbe, measuredAudio, probeFile } from '../src/main/probe'
import { matchMeasuredRelease, measuredReleaseVersion } from '../vendor/publisher/src/integrations/plutofish/release-selection'

const cleanup: Array<() => Promise<unknown>> = []
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn() })

test('MP2（电视录制 TS）与 MP3 音轨按实测规格自动新建并匹配版本', async () => {
  const ffmpeg = Bun.which('ffmpeg')
  if (!ffmpeg) throw new Error('离线集成测试需要本机 ffmpeg')
  const temp = await realpath(await mkdtemp(join(tmpdir(), 'watch-mpeg-audio-')))
  cleanup.push(() => rm(temp, { recursive: true, force: true }))
  const preset = { platform: 'TX', type: 'WEB-DL' }
  for (const [codec, encoder, name] of [['mp2', 'mp2', 'Show.S01E01.ts'], ['mp3', 'libmp3lame', 'Show.S01E02.mkv']]) {
    const file = join(temp, name)
    const generated = spawnSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=1920x1080:r=25:d=0.2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', encoder, '-ac', '2', '-y', file])
    expect(generated.status).toBe(0)
    const probed = await probeFile(findProbe(''), file, (await stat(file)).size, new AbortController().signal)
    expect(probed.media.audio).toMatchObject({ status: 'confirmed', codec, channels: 2 })
    expect(probed.tracks.audio).toEqual([expect.objectContaining({ codec, channels: 2 })])
    expect(matchMeasuredRelease([], probed.media, file, preset)).toEqual({ canCreate: true, reason: '未匹配到已有版本' })
    const version = measuredReleaseVersion(probed.media, file, 1, preset)
    expect(version.name).toBe(`S01.1080p.TX.WEB-DL.SDR.AVC.${codec.toUpperCase()}.2.0`)
    const existing = { id: 'r'.repeat(32), name: version.name, resolution: '1080p', dynamicRange: 'SDR', status: 'published' }
    expect(matchMeasuredRelease([existing], probed.media, file, preset).matchedId).toBe(existing.id)
  }
}, 20_000) // 包含两次真实编码和检测，允许 Windows 冷启动子进程。

test('本机探测与下载器同一主音轨规则：同规格归一、排除解说轨、识别 Atmos 与 DTS:X、不同规格保留候选', () => {
  const audio = (patch: Record<string, unknown> = {}) => ({ codec_type: 'audio', codec_name: 'eac3', channels: 2, disposition: { default: 0 }, ...patch })
  expect(measuredAudio([audio({ tags: { language: 'chi' } }), audio({ tags: { language: 'yue' } })]))
    .toMatchObject({ status: 'confirmed', codec: 'eac3', channels: 2, evidence: 'uniform_tracks' })
  expect(measuredAudio([audio({ codec_name: 'aac', disposition: { comment: 1 } }), audio({ channels: 6 })]))
    .toMatchObject({ status: 'confirmed', channels: 6, index: 1, evidence: 'main_track' })
  expect(measuredAudio([audio({ channels: 6, profile: 'Dolby Digital Plus + Dolby Atmos', disposition: { default: 1 } }), audio()]))
    .toMatchObject({ codec: 'eac3', atmos: true, evidence: 'container' })
  expect(measuredAudio([{ codec_type: 'audio', codec_name: 'dts', profile: 'DTS-HD MA + DTS:X', channels: 8 }]))
    .toMatchObject({ codec: 'dtsx', channels: 8, evidence: 'single_track' })
  const mixed = measuredAudio([audio(), audio({ codec_name: 'aac' })])
  expect(mixed.status).toBe('ambiguous')
  expect(mixed.tracks?.map(track => track.codec)).toEqual(['eac3', 'aac'])
  expect(measuredAudio([{ codec_type: 'video' }])).toEqual({ status: 'none' })
})
