/**
 * 证据归属迁移领域逻辑（纯函数，不依赖存储与框架，可独立测试）。
 *
 * 背景：旧约定把缺陷归属直接写进照片编号字段；新版把归属迁到独立的关系存储。
 * 本模块覆盖的规矩：
 *  - 旧编号精确解析：D1 与 D10 是两个不同缺陷，绝不按前缀/包含关系撮合；
 *    旧字段确实无法确定时保留原编号待核，不抢先分给当前正在查看的缺陷。
 *  - 初始迁移可断点续传（游标），且幂等：同一迁移项只应用一次。
 *  - 旧机迟到/离线回传的改挂：按操作号去重，重复处理只留一次有效变更；
 *    交接不依赖两部手机同时更新，改挂随时到达随时应用。
 *  - 复核凭据在打开签字流程时即快照当时所见清单；已签复核在归属转换后
 *    仍能从原凭据取回当时所见照片，已签证据的原归属留在迁移记录里。
 *  - 接班待办跟着有效归属走：改挂生效后，下一笔签收能领走的清单随之更新。
 */

// ── 实体与状态 ──

export type LinkState = '有效' | '待核' | '已改挂'

/** 关系存储：照片 → 缺陷的归属关系。每张照片同一时间最多一条未改挂关系。 */
export interface EvidenceLink {
  linkId: string
  photoRef: string
  /** 归属缺陷登记编号；待核时为空串，原编号只留在 photoRef 里 */
  defectCode: string
  state: LinkState
  source: '初始迁移' | '旧机回传' | '人工核实'
  /** 产生本条关系的操作号（幂等键） */
  opId: string
  createdAt: number
  /** 被本条关系改挂掉的上一条关系 */
  supersedes: string | null
}

/** 迁移记录：不可变审计流水，已签证据的原归属靠它回查。 */
export interface MigrationRecord {
  opId: string
  photoRef: string
  fromDefect: string
  toDefect: string
  result: '已应用' | '重复忽略' | '待核'
  /** 应用时该照片是否已被已签凭据钉住（原归属以凭据快照为准保留） */
  signedSnapshotKept: boolean
  receivedAt: number
}

/** 复核凭据：打开签字流程时快照当时所见照片清单，签字后不再变化。 */
export interface ReviewCredential {
  credentialId: string
  defectCode: string
  photoRefs: string[]
  openedBy: string
  openedAt: number
  signedBy: string
  signedAt: number | null
  status: '待签' | '已签'
}

/** 复核台账：已核实的照片归属。 */
export interface LedgerEntry {
  ledgerId: string
  photoRef: string
  defectCode: string
  verifiedBy: string
  verifiedAt: number
  credentialId: string
}

export interface EvidenceState {
  links: EvidenceLink[]
  migrations: MigrationRecord[]
  credentials: ReviewCredential[]
  ledger: LedgerEntry[]
  /** 初始迁移游标：已扫描到的照片下标，中断后从这里接着迁 */
  cursor: number
}

export function emptyEvidenceState(): EvidenceState {
  return { links: [], migrations: [], credentials: [], ledger: [], cursor: 0 }
}

// ── 旧编号解析 ──

export type LegacyParse =
  | { kind: 'unattributed' }
  | { kind: 'defect'; defectCode: string }
  | { kind: 'undetermined'; raw: string }

/** 照片自有编号前缀：旧约定里以该前缀开头的编号不代表缺陷归属。 */
export const PHOTO_OWN_PREFIX = 'PHOT'

export function parseLegacyAttribution(rawRef: string, defectCodes: ReadonlySet<string>): LegacyParse {
  const ref = rawRef.trim()
  if (!ref || ref.startsWith(PHOTO_OWN_PREFIX)) return { kind: 'unattributed' }
  // 精确对应登记编号：D1 与 D10 必须分别对应，不按前缀或包含关系撮合
  if (defectCodes.has(ref)) return { kind: 'defect', defectCode: ref }
  // 无法确定：保留原编号待核，不抢先分给任何缺陷
  return { kind: 'undetermined', raw: ref }
}

// ── 查询 ──

/** 照片当前未改挂的关系（有效或待核）。 */
export function activeLinkOf(state: EvidenceState, photoRef: string): EvidenceLink | null {
  return state.links.find((l) => l.photoRef === photoRef && l.state !== '已改挂') ?? null
}

/** 缺陷关联清单：当前有效归属该缺陷的照片编号。 */
export function defectEvidenceList(state: EvidenceState, defectCode: string): string[] {
  return state.links
    .filter((l) => l.state === '有效' && l.defectCode === defectCode)
    .map((l) => l.photoRef)
}

/** 待核清单：保留原编号、尚未确定归属的照片。 */
export function pendingReviewList(state: EvidenceState): string[] {
  return state.links.filter((l) => l.state === '待核').map((l) => l.photoRef)
}

// ── 初始迁移（可断点续传、幂等） ──

export interface LegacyPhotoRef {
  photoRef: string
}

export interface MigrateBatchResult {
  applied: number
  pending: number
  skipped: number
  done: boolean
  cursor: number
}

export function migrateBatch(
  state: EvidenceState,
  photos: readonly LegacyPhotoRef[],
  defectCodes: readonly string[],
  batchSize: number,
  now: number,
): MigrateBatchResult {
  const codeSet = new Set(defectCodes)
  const seenOps = new Set(state.migrations.map((m) => m.opId))
  let applied = 0
  let pending = 0
  let skipped = 0
  const end = Math.min(state.cursor + Math.max(batchSize, 1), photos.length)

  for (let i = state.cursor; i < end; i++) {
    const photoRef = photos[i].photoRef.trim()
    const opId = `mig:${photoRef}`
    // 幂等：同一迁移项只应用一次，游标丢失重跑也不产生第二次变更
    if (seenOps.has(opId)) {
      skipped++
      continue
    }
    const parsed = parseLegacyAttribution(photoRef, codeSet)
    if (parsed.kind === 'unattributed') {
      skipped++
      continue
    }
    // 旧机改挂已先行到达的，基线迁移不覆盖更新的归属
    if (activeLinkOf(state, photoRef)) {
      skipped++
      continue
    }
    if (parsed.kind === 'defect') {
      state.links.push({
        linkId: `link:${opId}`,
        photoRef,
        defectCode: parsed.defectCode,
        state: '有效',
        source: '初始迁移',
        opId,
        createdAt: now,
        supersedes: null,
      })
      state.migrations.push({
        opId, photoRef, fromDefect: '', toDefect: parsed.defectCode,
        result: '已应用', signedSnapshotKept: false, receivedAt: now,
      })
      applied++
    } else {
      state.links.push({
        linkId: `link:${opId}`,
        photoRef,
        defectCode: '',
        state: '待核',
        source: '初始迁移',
        opId,
        createdAt: now,
        supersedes: null,
      })
      state.migrations.push({
        opId, photoRef, fromDefect: '', toDefect: '',
        result: '待核', signedSnapshotKept: false, receivedAt: now,
      })
      pending++
    }
  }
  state.cursor = end
  return { applied, pending, skipped, done: state.cursor >= photos.length, cursor: state.cursor }
}

// ── 旧机回传改挂（幂等，迟到也安全） ──

export interface ReassignOp {
  opId: string
  photoRef: string
  toDefect: string
  source?: '旧机回传' | '人工核实'
}

export interface ReassignResult {
  result: '已应用' | '重复忽略' | '待核'
  fromDefect: string
  signedSnapshotKept: boolean
}

export function applyReassignment(
  state: EvidenceState,
  op: ReassignOp,
  defectCodes: readonly string[],
  now: number,
): ReassignResult {
  const photoRef = op.photoRef.trim()
  const toDefect = op.toDefect.trim()
  // 幂等：同一笔旧改挂重复回传，只留一次有效变更
  if (state.migrations.some((m) => m.opId === op.opId)) {
    return { result: '重复忽略', fromDefect: activeLinkOf(state, photoRef)?.defectCode ?? '', signedSnapshotKept: false }
  }

  const current = activeLinkOf(state, photoRef)
  const fromDefect = current?.defectCode ?? ''
  // 已签凭据钉住的照片：凭据快照不动，原归属留在迁移记录里供历史编号回查
  const signedSnapshotKept = state.credentials.some(
    (c) => c.status === '已签' && c.photoRefs.includes(photoRef),
  )

  // 目标缺陷必须精确对应；无法确定时保留原编号待核，不抢先分给当前查看的缺陷
  const determined = new Set(defectCodes).has(toDefect)

  if (current) current.state = '已改挂'
  state.links.push({
    linkId: `link:${op.opId}`,
    photoRef,
    defectCode: determined ? toDefect : '',
    state: determined ? '有效' : '待核',
    source: op.source ?? '旧机回传',
    opId: op.opId,
    createdAt: now,
    supersedes: current?.linkId ?? null,
  })
  state.migrations.push({
    opId: op.opId,
    photoRef,
    fromDefect,
    toDefect: determined ? toDefect : '',
    result: determined ? '已应用' : '待核',
    signedSnapshotKept,
    receivedAt: now,
  })
  return { result: determined ? '已应用' : '待核', fromDefect, signedSnapshotKept }
}

// ── 复核凭据（打开即快照） ──

export function openCredential(
  state: EvidenceState,
  defectCode: string,
  openedBy: string,
  now: number,
): ReviewCredential {
  // 打开签字流程即快照当时所见清单：之后迟到的改挂不影响本凭据
  const credential: ReviewCredential = {
    credentialId: `cred-${state.credentials.length + 1}`,
    defectCode,
    photoRefs: defectEvidenceList(state, defectCode),
    openedBy,
    openedAt: now,
    signedBy: '',
    signedAt: null,
    status: '待签',
  }
  state.credentials.push(credential)
  return credential
}

export interface SignResult {
  ok: boolean
  message: string
  credential: ReviewCredential | null
}

export function signCredential(
  state: EvidenceState,
  credentialId: string,
  signedBy: string,
  now: number,
): SignResult {
  const credential = state.credentials.find((c) => c.credentialId === credentialId)
  if (!credential) return { ok: false, message: '复核凭据不存在', credential: null }
  if (credential.status === '已签') return { ok: false, message: '该凭据已签字，不得重复签署', credential }
  credential.status = '已签'
  credential.signedBy = signedBy
  credential.signedAt = now
  // 已核实的照片归属写入复核台账：以凭据快照（签字当时所见归属）为准
  for (const photoRef of credential.photoRefs) {
    appendLedger(state, photoRef, credential.defectCode, signedBy, now, credential.credentialId)
  }
  return { ok: true, message: `已签字确认 ${credential.photoRefs.length} 张照片的归属`, credential }
}

/** 已签复核取回当时所见照片：只认凭据快照，不看关系表现状。 */
export function signedPhotoRefs(state: EvidenceState, credentialId: string): string[] {
  const credential = state.credentials.find((c) => c.credentialId === credentialId)
  return credential ? [...credential.photoRefs] : []
}

// ── 认领证据（手机复核从缺陷关联清单直接认领） ──

export interface ClaimResult {
  ok: boolean
  message: string
}

export function claimEvidence(
  state: EvidenceState,
  defectCode: string,
  photoRef: string,
  operator: string,
  now: number,
): ClaimResult {
  const link = activeLinkOf(state, photoRef)
  if (!link || link.state !== '有效' || link.defectCode !== defectCode) {
    return { ok: false, message: `照片 ${photoRef} 不在缺陷 ${defectCode} 当前关联清单中，无法认领` }
  }
  appendLedger(state, photoRef, defectCode, operator, now, '')
  return { ok: true, message: `已认领证据 ${photoRef} 并记入复核台账` }
}

function appendLedger(
  state: EvidenceState,
  photoRef: string,
  defectCode: string,
  verifiedBy: string,
  now: number,
  credentialId: string,
): void {
  // 同一照片同一归属只核实一次，重复认领/签字不重复入账
  if (state.ledger.some((e) => e.photoRef === photoRef && e.defectCode === defectCode)) return
  state.ledger.push({
    ledgerId: `ledg-${state.ledger.length + 1}`,
    photoRef,
    defectCode,
    verifiedBy,
    verifiedAt: now,
    credentialId,
  })
}

// ── 接班待办（跟着有效归属走） ──

export interface HandoverTodoGroup {
  defectCode: string
  photoRefs: string[]
}

export function handoverTodo(state: EvidenceState): HandoverTodoGroup[] {
  // 已签凭据领走的照片不再出现在待办里
  const signed = new Set(
    state.credentials.filter((c) => c.status === '已签').flatMap((c) => c.photoRefs),
  )
  const groups = new Map<string, string[]>()
  for (const link of state.links) {
    if (link.state !== '有效' || signed.has(link.photoRef)) continue
    const list = groups.get(link.defectCode) ?? []
    list.push(link.photoRef)
    groups.set(link.defectCode, list)
  }
  return [...groups.entries()]
    .map(([defectCode, photoRefs]) => ({ defectCode, photoRefs }))
    .sort((a, b) => a.defectCode.localeCompare(b.defectCode))
}

// ── 历史编号反查 ──

export interface LegacyLookup {
  photoRef: string
  /** 当前未改挂关系（有效或待核） */
  current: EvidenceLink | null
  /** 全部关系历史（含已改挂） */
  history: EvidenceLink[]
  /** 涉及该编号的迁移记录（含每次改挂的原归属） */
  migrations: MigrationRecord[]
  /** 复核台账中的核实记录 */
  ledger: LedgerEntry[]
  /** 钉住该编号的已签凭据（原归属以凭据快照为准） */
  signedCredentials: ReviewCredential[]
}

export function lookupByLegacyNumber(state: EvidenceState, photoRef: string): LegacyLookup {
  const ref = photoRef.trim()
  return {
    photoRef: ref,
    current: activeLinkOf(state, ref),
    history: state.links.filter((l) => l.photoRef === ref),
    migrations: state.migrations.filter((m) => m.photoRef === ref),
    ledger: state.ledger.filter((e) => e.photoRef === ref),
    signedCredentials: state.credentials.filter(
      (c) => c.status === '已签' && c.photoRefs.includes(ref),
    ),
  }
}
