/**
 * 证据归属迁移领域逻辑测试。
 * 运行：npm run test:evidence（node --experimental-strip-types）
 *
 * 场景对应需求：
 *  1. 旧编号精确解析，D1 与 D10 分别对应
 *  2. 无法确定的旧字段保留原编号待核，不抢先分给当前查看的缺陷
 *  3. 初始迁移可断点续传，分批与一次全迁结果一致
 *  4. 迁移幂等：重复处理只留一次有效变更
 *  5. 旧机改挂生效，接班待办跟着有效归属更新
 *  6. 同一笔旧改挂重复回传只留一次有效变更
 *  7. 改挂目标无法确定时保留原编号待核
 *  8. 迟到改挂 vs 已打开的签字流程：签字人从原凭据取回当时所见照片
 *  9. 已签之后改挂：已签复核仍找到先前照片，原归属留在迁移记录
 * 10. 手机复核从缺陷关联清单认领证据，重复认领不重复入账
 */
import assert from 'node:assert/strict'

import {
  applyReassignment,
  claimEvidence,
  defectEvidenceList,
  emptyEvidenceState,
  handoverTodo,
  lookupByLegacyNumber,
  migrateBatch,
  openCredential,
  parseLegacyAttribution,
  pendingReviewList,
  signCredential,
  signedPhotoRefs,
} from '../src/domain/evidence.ts'

const DEFECTS = ['D1', 'D10']
let passed = 0

function test(name: string, fn: () => void): void {
  try {
    fn()
    passed++
    console.log(`ok ${passed} - ${name}`)
  } catch (error) {
    console.error(`not ok - ${name}`)
    throw error
  }
}

// 1. 旧编号精确解析：D1 与 D10 分别对应
test('旧编号精确解析，D1 与 D10 分别对应', () => {
  const codes = new Set(DEFECTS)
  assert.deepEqual(parseLegacyAttribution('D1', codes), { kind: 'defect', defectCode: 'D1' })
  assert.deepEqual(parseLegacyAttribution('D10', codes), { kind: 'defect', defectCode: 'D10' })
  assert.deepEqual(parseLegacyAttribution(' D1 ', codes), { kind: 'defect', defectCode: 'D1' })
  assert.equal(parseLegacyAttribution('', codes).kind, 'unattributed')
  assert.equal(parseLegacyAttribution('PHOT-0001', codes).kind, 'unattributed')
  const undetermined = parseLegacyAttribution('D1-补拍', codes)
  assert.equal(undetermined.kind, 'undetermined')
})

// 2. 初始迁移：精确归属；无法确定的保留原编号待核，不抢先分配
test('初始迁移精确归属，无法确定的保留原编号待核', () => {
  const state = emptyEvidenceState()
  const photos = [{ photoRef: 'D1' }, { photoRef: 'D10' }, { photoRef: 'D1-补拍' }, { photoRef: 'PHOT-9' }]
  const result = migrateBatch(state, photos, DEFECTS, 100, 1000)
  assert.equal(result.applied, 2)
  assert.equal(result.pending, 1)
  assert.equal(result.skipped, 1)
  assert.equal(result.done, true)
  assert.deepEqual(defectEvidenceList(state, 'D1'), ['D1'])
  assert.deepEqual(defectEvidenceList(state, 'D10'), ['D10'])
  assert.deepEqual(pendingReviewList(state), ['D1-补拍'])
  // 待核项没有被分给任何缺陷
  assert.equal(state.links.find((l) => l.photoRef === 'D1-补拍')?.defectCode, '')
})

// 3. 断点续传：分批迁移与一次全迁结果一致
test('迁移中断后可接着迁移，分批与全迁结果一致', () => {
  const photos = [{ photoRef: 'D1' }, { photoRef: 'D10' }, { photoRef: 'D1-补拍' }, { photoRef: 'PHOT-9' }]
  const once = emptyEvidenceState()
  migrateBatch(once, photos, DEFECTS, 100, 1000)

  const resumed = emptyEvidenceState()
  const first = migrateBatch(resumed, photos, DEFECTS, 1, 1000)
  assert.equal(first.done, false) // 模拟中断
  migrateBatch(resumed, photos, DEFECTS, 2, 1000) // 接着迁
  const last = migrateBatch(resumed, photos, DEFECTS, 100, 1000)
  assert.equal(last.done, true)
  assert.deepEqual(resumed.links, once.links)
  assert.deepEqual(resumed.migrations, once.migrations)
})

// 4. 迁移幂等：游标丢失重跑也只留一次有效变更
test('重复迁移只留一次有效变更', () => {
  const state = emptyEvidenceState()
  migrateBatch(state, [{ photoRef: 'D1' }], DEFECTS, 100, 1000)
  state.cursor = 0 // 模拟游标丢失后重跑
  const again = migrateBatch(state, [{ photoRef: 'D1' }], DEFECTS, 100, 2000)
  assert.equal(again.applied, 0)
  assert.equal(again.skipped, 1)
  assert.equal(state.links.length, 1)
  assert.equal(state.migrations.length, 1)
})

// 5. 旧机改挂生效，接班待办跟着有效归属更新
test('旧机改挂后接班待办跟着有效归属走', () => {
  const state = emptyEvidenceState()
  migrateBatch(state, [{ photoRef: 'D1' }, { photoRef: 'D10' }], DEFECTS, 100, 1000)
  const before = handoverTodo(state)
  assert.deepEqual(before.find((g) => g.defectCode === 'D1')?.photoRefs, ['D1'])

  const result = applyReassignment(state, { opId: 'old-1', photoRef: 'D1', toDefect: 'D10' }, DEFECTS, 2000)
  assert.equal(result.result, '已应用')
  assert.equal(result.fromDefect, 'D1')
  assert.deepEqual(defectEvidenceList(state, 'D1'), [])
  assert.deepEqual(defectEvidenceList(state, 'D10'), ['D10', 'D1'])

  const after = handoverTodo(state)
  assert.equal(after.find((g) => g.defectCode === 'D1'), undefined)
  assert.deepEqual(after.find((g) => g.defectCode === 'D10')?.photoRefs, ['D10', 'D1'])
})

// 6. 同一笔旧改挂重复回传，只留一次有效变更
test('重复处理一个旧改挂只留一次有效变更', () => {
  const state = emptyEvidenceState()
  migrateBatch(state, [{ photoRef: 'D1' }], DEFECTS, 100, 1000)
  applyReassignment(state, { opId: 'old-2', photoRef: 'D1', toDefect: 'D10' }, DEFECTS, 2000)
  const dup = applyReassignment(state, { opId: 'old-2', photoRef: 'D1', toDefect: 'D10' }, DEFECTS, 3000)
  assert.equal(dup.result, '重复忽略')
  assert.equal(state.links.filter((l) => l.state === '有效').length, 1)
  assert.equal(state.links.filter((l) => l.state === '已改挂').length, 1)
  assert.equal(state.migrations.filter((m) => m.opId === 'old-2').length, 1)
})

// 7. 改挂目标无法确定：保留原编号待核，不抢先分给当前查看的缺陷
test('改挂目标无法确定时保留原编号待核', () => {
  const state = emptyEvidenceState()
  migrateBatch(state, [{ photoRef: 'D1' }], DEFECTS, 100, 1000)
  const result = applyReassignment(state, { opId: 'old-3', photoRef: 'D1', toDefect: 'D1X' }, DEFECTS, 2000)
  assert.equal(result.result, '待核')
  assert.deepEqual(pendingReviewList(state), ['D1'])
  assert.deepEqual(defectEvidenceList(state, 'D1'), [])
  assert.deepEqual(defectEvidenceList(state, 'D10'), [])
})

// 8. 关系表开始给 D1 提供复核凭据时旧机改挂迟到：签字人从原凭据取回当时所见照片
test('迟到改挂不影响已打开的签字流程，签字人取回当时所见照片', () => {
  const state = emptyEvidenceState()
  migrateBatch(state, [{ photoRef: 'D1' }, { photoRef: 'D10' }], DEFECTS, 100, 1000)
  // 原签字流程已经打开了这张照片（凭据快照当时所见清单）
  const cred = openCredential(state, 'D1', '复核员甲', 1500)
  assert.deepEqual(cred.photoRefs, ['D1'])
  // 旧机一笔改挂到 D10 的操作迟到
  const late = applyReassignment(state, { opId: 'old-4', photoRef: 'D1', toDefect: 'D10' }, DEFECTS, 2000)
  assert.equal(late.result, '已应用')
  // 签字：从原凭据取回当时所见照片
  const sign = signCredential(state, cred.credentialId, '复核员甲', 2500)
  assert.equal(sign.ok, true)
  assert.deepEqual(signedPhotoRefs(state, cred.credentialId), ['D1'])
  // 已签复核在转换后仍能找到先前关联的照片；关系表现状已是 D10
  assert.deepEqual(defectEvidenceList(state, 'D10'), ['D10', 'D1'])
  const lookup = lookupByLegacyNumber(state, 'D1')
  assert.equal(lookup.current?.defectCode, 'D10')
  assert.equal(lookup.ledger[0]?.defectCode, 'D1') // 台账记的是签字当时所见归属
  assert.equal(lookup.signedCredentials.length, 1)
  // 历史编号反查得到原归属
  const mig = lookup.migrations.find((m) => m.opId === 'old-4')
  assert.equal(mig?.fromDefect, 'D1')
  assert.equal(mig?.toDefect, 'D10')
})

// 9. 已签之后改挂才到：已签复核仍找到先前照片，原归属留在迁移记录
test('已签证据的原归属留在迁移记录，供历史编号回查', () => {
  const state = emptyEvidenceState()
  migrateBatch(state, [{ photoRef: 'D1' }], DEFECTS, 100, 1000)
  const cred = openCredential(state, 'D1', '复核员甲', 1500)
  signCredential(state, cred.credentialId, '复核员甲', 1600)
  const late = applyReassignment(state, { opId: 'old-5', photoRef: 'D1', toDefect: 'D10' }, DEFECTS, 2000)
  assert.equal(late.result, '已应用')
  assert.equal(late.signedSnapshotKept, true)
  // 已签复核仍能找到先前关联的照片
  assert.deepEqual(signedPhotoRefs(state, cred.credentialId), ['D1'])
  const lookup = lookupByLegacyNumber(state, 'D1')
  assert.equal(lookup.current?.defectCode, 'D10')
  assert.equal(lookup.migrations.find((m) => m.opId === 'old-5')?.fromDefect, 'D1')
  assert.equal(lookup.migrations.find((m) => m.opId === 'old-5')?.signedSnapshotKept, true)
  assert.equal(lookup.signedCredentials[0]?.defectCode, 'D1')
})

// 10. 手机复核从缺陷关联清单认领证据；签收后待办更新；重复认领不重复入账
test('从缺陷关联清单认领证据，签收后接班待办更新', () => {
  const state = emptyEvidenceState()
  migrateBatch(state, [{ photoRef: 'D1' }], DEFECTS, 100, 1000)
  // 不在 D10 清单里，领不走
  const bad = claimEvidence(state, 'D10', 'D1', '复核员乙', 1500)
  assert.equal(bad.ok, false)
  // 从 D1 清单认领
  const good = claimEvidence(state, 'D1', 'D1', '复核员乙', 1500)
  assert.equal(good.ok, true)
  claimEvidence(state, 'D1', 'D1', '复核员乙', 1600) // 重复认领
  assert.equal(state.ledger.length, 1)
  assert.equal(state.ledger[0]?.defectCode, 'D1')
  // 签字领走后，下一笔签收的待办里不再出现
  const cred = openCredential(state, 'D1', '接班人', 1700)
  signCredential(state, cred.credentialId, '接班人', 1800)
  assert.equal(handoverTodo(state).find((g) => g.defectCode === 'D1'), undefined)
})

console.log(`\n${passed} 个场景全部通过`)
