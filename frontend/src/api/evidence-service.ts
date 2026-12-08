import { listRows } from '@/data/local-store'
import { loadEvidenceState, resetEvidenceState, saveEvidenceState } from '@/data/evidence-store'
import {
  applyReassignment,
  claimEvidence,
  defectEvidenceList,
  handoverTodo,
  lookupByLegacyNumber,
  migrateBatch,
  openCredential,
  pendingReviewList,
  signCredential,
} from '@/domain/evidence'
import type {
  ClaimResult,
  EvidenceState,
  HandoverTodoGroup,
  LegacyLookup,
  MigrateBatchResult,
  ReassignOp,
  ReassignResult,
  ReviewCredential,
  SignResult,
} from '@/domain/evidence'
import type { EntryRow } from '@/data/types'

// 证据归属迁移服务：旧照片编号里的缺陷归属 → 独立关系存储。
// 关系表与旧编号各写各的，交接不依赖两部手机同时更新；旧机回传随时应用。

async function defectCodes(): Promise<string[]> {
  const defects = await listRows('defect')
  return defects.map((d) => String(d['登记编号'] ?? '').trim()).filter(Boolean)
}

async function legacyPhotoRefs(): Promise<{ photoRef: string }[]> {
  const photos = await listRows('photo')
  return photos
    .map((p) => ({ photoRef: String(p['编号照片'] ?? '').trim() }))
    .filter((p) => p.photoRef !== '')
}

export function getEvidenceState(): EvidenceState {
  return loadEvidenceState()
}

// ── 初始迁移：分批推进游标，中断后接着迁 ──

export async function runMigrationBatch(batchSize = 2): Promise<MigrateBatchResult & { total: number }> {
  const state = loadEvidenceState()
  const [photos, codes] = await Promise.all([legacyPhotoRefs(), defectCodes()])
  const result = migrateBatch(state, photos, codes, batchSize, Date.now())
  saveEvidenceState(state)
  return { ...result, total: photos.length }
}

export async function runMigrationAll(): Promise<MigrateBatchResult & { total: number }> {
  const state = loadEvidenceState()
  const [photos, codes] = await Promise.all([legacyPhotoRefs(), defectCodes()])
  const result = migrateBatch(state, photos, codes, photos.length || 1, Date.now())
  saveEvidenceState(state)
  return { ...result, total: photos.length }
}

export async function migrationProgress(): Promise<{ cursor: number; total: number }> {
  const state = loadEvidenceState()
  const photos = await legacyPhotoRefs()
  return { cursor: state.cursor, total: photos.length }
}

// ── 旧机回传改挂：同操作号只留一次有效变更 ──

export async function applyLegacyReassignment(op: ReassignOp): Promise<ReassignResult> {
  const state = loadEvidenceState()
  const codes = await defectCodes()
  const result = applyReassignment(state, op, codes, Date.now())
  saveEvidenceState(state)
  return result
}

// ── 缺陷关联清单 / 待核清单 ──

export function defectEvidence(defectCode: string): string[] {
  return defectEvidenceList(loadEvidenceState(), defectCode)
}

export function pendingReview(): string[] {
  return pendingReviewList(loadEvidenceState())
}

// ── 复核凭据：打开即快照，签字入账 ──

export function openReviewCredential(defectCode: string, openedBy: string): ReviewCredential {
  const state = loadEvidenceState()
  const credential = openCredential(state, defectCode, openedBy, Date.now())
  saveEvidenceState(state)
  return credential
}

export function signReviewCredential(credentialId: string, signedBy: string): SignResult {
  const state = loadEvidenceState()
  const result = signCredential(state, credentialId, signedBy, Date.now())
  saveEvidenceState(state)
  return result
}

// ── 手机复核认领证据 ──

export function claimPhotoEvidence(defectCode: string, photoRef: string, operator: string): ClaimResult {
  const state = loadEvidenceState()
  const result = claimEvidence(state, defectCode, photoRef, operator, Date.now())
  saveEvidenceState(state)
  return result
}

// ── 接班待办 ──

export function handoverTodoList(): HandoverTodoGroup[] {
  return handoverTodo(loadEvidenceState())
}

// ── 历史编号反查：关系/迁移记录/台账/已签凭据 + 实物证据（照片行） ──

export interface LegacyLookupResult extends LegacyLookup {
  photoRow: EntryRow | null
}

export async function lookupLegacyNumber(photoRef: string): Promise<LegacyLookupResult> {
  const state = loadEvidenceState()
  const lookup = lookupByLegacyNumber(state, photoRef)
  const photos = await listRows('photo')
  const ref = photoRef.trim()
  const photoRow = photos.find((p) => String(p['编号照片'] ?? '').trim() === ref) ?? null
  return { ...lookup, photoRow }
}

// ── 重置迁移（重新来过） ──

export function resetEvidence(): EvidenceState {
  return resetEvidenceState()
}
