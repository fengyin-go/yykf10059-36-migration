<template>
  <section class="page evidence-page">
    <header class="page-head">
      <div>
        <h2>证据归属迁移</h2>
        <p class="page-desc">
          旧照片编号里的缺陷归属迁到独立关系存储；已核实归属入复核台账，手机复核从缺陷关联清单认领证据，历史编号可反查实物证据。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn primary" type="button" data-testid="migrate-batch" @click="migrateOneBatch">
          迁移一批
        </button>
        <button class="btn" type="button" data-testid="migrate-all" @click="migrateAll">
          全部迁完
        </button>
        <button class="btn ghost" type="button" data-testid="migrate-reset" @click="resetMigration">
          重置迁移
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article class="stat-card">
        <span class="stat-label">迁移进度</span>
        <strong class="stat-value">{{ progress.cursor }}/{{ progress.total }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">有效关系</span>
        <strong class="stat-value">{{ activeCount }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">待核编号</span>
        <strong class="stat-value">{{ pendingList.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">台账已核实</span>
        <strong class="stat-value">{{ state.ledger.length }}</strong>
      </article>
    </div>

    <p v-if="lastMessage" class="status-legend">
      <span class="legend-item">{{ lastMessage }}</span>
    </p>

    <!-- 旧机回传改挂 -->
    <h3>旧机回传改挂</h3>
    <form class="filter-bar" @submit.prevent="submitReassign">
      <label class="filter-item">
        <span>操作号（幂等键）</span>
        <input v-model="reassignForm.opId" data-testid="reassign-op" placeholder="如 old-0001" />
      </label>
      <label class="filter-item">
        <span>照片编号</span>
        <input v-model="reassignForm.photoRef" data-testid="reassign-photo" placeholder="旧照片编号" />
      </label>
      <label class="filter-item">
        <span>改挂目标缺陷</span>
        <input v-model="reassignForm.toDefect" data-testid="reassign-target" placeholder="缺陷登记编号" />
      </label>
      <button class="btn" data-testid="reassign-submit" type="submit">应用改挂</button>
    </form>

    <!-- 缺陷关联清单 + 认领 -->
    <h3>缺陷关联清单</h3>
    <form class="filter-bar" @submit.prevent>
      <label class="filter-item">
        <span>缺陷登记编号</span>
        <input v-model="selectedDefect" data-testid="evidence-defect" placeholder="如 DEFE-0001" />
      </label>
      <label class="filter-item">
        <span>复核人</span>
        <input v-model="operator" data-testid="operator" placeholder="复核人姓名" />
      </label>
      <button class="btn" type="button" data-testid="open-credential" @click="openSign">
        打开复核凭据
      </button>
    </form>
    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr><th>照片编号</th><th>操作</th></tr>
      </thead>
      <tbody>
        <tr v-for="ref in defectList" :key="ref" :data-testid="`evidence-${ref}`">
          <td>{{ ref }}</td>
          <td class="row-actions">
            <button class="link" type="button" :data-testid="`claim-${ref}`" @click="claim(ref)">
              认领证据
            </button>
          </td>
        </tr>
        <tr v-if="!defectList.length">
          <td colspan="2" class="empty-state">该缺陷当前没有有效关联照片</td>
        </tr>
      </tbody>
    </table></div>

    <!-- 复核凭据 -->
    <h3>复核凭据</h3>
    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr><th>凭据号</th><th>缺陷</th><th>当时所见照片</th><th>状态</th><th>操作</th></tr>
      </thead>
      <tbody>
        <tr v-for="cred in state.credentials" :key="cred.credentialId" :data-testid="`cred-${cred.credentialId}`">
          <td>{{ cred.credentialId }}</td>
          <td>{{ cred.defectCode }}</td>
          <td>{{ cred.photoRefs.join('、') || '（空）' }}</td>
          <td>{{ cred.status }}</td>
          <td class="row-actions">
            <button
              v-if="cred.status === '待签'"
              class="link"
              type="button"
              :data-testid="`sign-${cred.credentialId}`"
              @click="sign(cred.credentialId)"
            >
              签字
            </button>
            <span v-else>{{ cred.signedBy }}</span>
          </td>
        </tr>
        <tr v-if="!state.credentials.length">
          <td colspan="5" class="empty-state">尚无复核凭据</td>
        </tr>
      </tbody>
    </table></div>

    <!-- 待核清单 -->
    <h3>待核编号（保留原编号，未确定归属）</h3>
    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr><th>照片编号</th><th>人工核实到缺陷</th><th>操作</th></tr>
      </thead>
      <tbody>
        <tr v-for="ref in pendingList" :key="ref" :data-testid="`pending-${ref}`">
          <td>{{ ref }}</td>
          <td>
            <input v-model="verifyTargets[ref]" :data-testid="`verify-target-${ref}`" placeholder="缺陷登记编号" />
          </td>
          <td class="row-actions">
            <button class="link" type="button" :data-testid="`verify-${ref}`" @click="verify(ref)">
              核实归属
            </button>
          </td>
        </tr>
        <tr v-if="!pendingList.length">
          <td colspan="3" class="empty-state">没有待核编号</td>
        </tr>
      </tbody>
    </table></div>

    <!-- 接班待办 -->
    <h3>接班待办（按有效归属，下一笔签收可领走的证据）</h3>
    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr><th>缺陷</th><th>待认领照片</th></tr>
      </thead>
      <tbody>
        <tr v-for="group in todoList" :key="group.defectCode" :data-testid="`todo-${group.defectCode}`">
          <td>{{ group.defectCode }}</td>
          <td>{{ group.photoRefs.join('、') }}</td>
        </tr>
        <tr v-if="!todoList.length">
          <td colspan="2" class="empty-state">待办为空，全部证据已签收</td>
        </tr>
      </tbody>
    </table></div>

    <!-- 历史编号反查 -->
    <h3>历史编号反查</h3>
    <form class="filter-bar" @submit.prevent="lookup">
      <label class="filter-item">
        <span>旧照片编号</span>
        <input v-model="lookupRef" data-testid="lookup-ref" placeholder="输入历史编号" />
      </label>
      <button class="btn" data-testid="lookup-submit" type="submit">反查</button>
    </form>
    <div v-if="lookupResult" class="table-scroll" data-testid="lookup-result"><table class="data-table">
      <tbody>
        <tr><th>当前归属</th><td>{{ lookupResult.current?.defectCode || (lookupResult.current ? '待核' : '无关系记录') }}</td></tr>
        <tr><th>实物证据</th><td>{{ lookupResult.photoRow ? `照片#${lookupResult.photoRow.id}（${lookupResult.photoRow['拍摄对象']}）` : '未找到照片' }}</td></tr>
        <tr>
          <th>迁移记录</th>
          <td>
            <span v-for="m in lookupResult.migrations" :key="m.opId" class="legend-item">
              {{ m.opId }}：{{ m.fromDefect || '无' }} → {{ m.toDefect || '待核' }}（{{ m.result }}）
            </span>
            <span v-if="!lookupResult.migrations.length">无</span>
          </td>
        </tr>
        <tr>
          <th>台账核实</th>
          <td>
            <span v-for="e in lookupResult.ledger" :key="e.ledgerId" class="legend-item">
              {{ e.defectCode }}（{{ e.verifiedBy }}）
            </span>
            <span v-if="!lookupResult.ledger.length">无</span>
          </td>
        </tr>
        <tr>
          <th>已签凭据</th>
          <td>
            <span v-for="c in lookupResult.signedCredentials" :key="c.credentialId" class="legend-item">
              {{ c.credentialId }}（归属 {{ c.defectCode }}）
            </span>
            <span v-if="!lookupResult.signedCredentials.length">无</span>
          </td>
        </tr>
      </tbody>
    </table></div>

    <!-- 迁移记录流水 -->
    <h3>迁移记录</h3>
    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr><th>操作号</th><th>照片编号</th><th>原归属</th><th>新归属</th><th>结果</th><th>已签钉住</th></tr>
      </thead>
      <tbody>
        <tr v-for="m in state.migrations" :key="m.opId" :data-testid="`mig-${m.opId}`">
          <td>{{ m.opId }}</td>
          <td>{{ m.photoRef }}</td>
          <td>{{ m.fromDefect || '—' }}</td>
          <td>{{ m.toDefect || '待核' }}</td>
          <td>{{ m.result }}</td>
          <td>{{ m.signedSnapshotKept ? '是' : '否' }}</td>
        </tr>
        <tr v-if="!state.migrations.length">
          <td colspan="6" class="empty-state">尚无迁移记录</td>
        </tr>
      </tbody>
    </table></div>

    <footer class="page-foot">
      <span>关系存储与旧编号各自落盘，旧机回传随时应用，交接不依赖两部手机同时更新</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'

import {
  applyLegacyReassignment,
  claimPhotoEvidence,
  defectEvidence,
  getEvidenceState,
  handoverTodoList,
  lookupLegacyNumber,
  migrationProgress,
  openReviewCredential,
  pendingReview,
  resetEvidence,
  runMigrationAll,
  runMigrationBatch,
  signReviewCredential,
} from '@/api/evidence-service'
import type { EvidenceState } from '@/domain/evidence'
import type { LegacyLookupResult } from '@/api/evidence-service'

const state = ref<EvidenceState>(getEvidenceState())
const progress = ref({ cursor: 0, total: 0 })
const lastMessage = ref('')
const errorMessage = ref('')
const selectedDefect = ref('')
const operator = ref('复核员')
const lookupRef = ref('')
const lookupResult = ref<LegacyLookupResult | null>(null)
const reassignForm = reactive({ opId: '', photoRef: '', toDefect: '' })
const verifyTargets = ref<Record<string, string>>({})

const activeCount = computed(() => state.value.links.filter((l) => l.state === '有效').length)
const pendingList = computed(() => pendingReview())
const defectList = computed(() => (selectedDefect.value.trim() ? defectEvidence(selectedDefect.value.trim()) : []))
const todoList = computed(() => handoverTodoList())

function refresh() {
  state.value = getEvidenceState()
}

async function refreshProgress() {
  progress.value = await migrationProgress()
}

async function migrateOneBatch() {
  errorMessage.value = ''
  const result = await runMigrationBatch(2)
  lastMessage.value = result.done
    ? `迁移完成：本批应用 ${result.applied}，待核 ${result.pending}，跳过 ${result.skipped}`
    : `已迁到 ${result.cursor}/${result.total}，中断后可接着迁`
  refresh()
  await refreshProgress()
}

async function migrateAll() {
  errorMessage.value = ''
  const result = await runMigrationAll()
  lastMessage.value = `全部迁完：应用 ${result.applied}，待核 ${result.pending}，跳过 ${result.skipped}`
  refresh()
  await refreshProgress()
}

async function resetMigration() {
  resetEvidence()
  lastMessage.value = '迁移状态已重置，可重新迁移'
  refresh()
  await refreshProgress()
}

async function submitReassign() {
  errorMessage.value = ''
  if (!reassignForm.opId.trim() || !reassignForm.photoRef.trim()) {
    errorMessage.value = '操作号与照片编号必填'
    return
  }
  const result = await applyLegacyReassignment({
    opId: reassignForm.opId.trim(),
    photoRef: reassignForm.photoRef.trim(),
    toDefect: reassignForm.toDefect.trim(),
  })
  lastMessage.value =
    result.result === '重复忽略'
      ? `操作 ${reassignForm.opId} 已处理过，只留一次有效变更`
      : result.result === '待核'
        ? `目标无法确定，照片 ${reassignForm.photoRef} 保留原编号待核`
        : `改挂已应用：${result.fromDefect || '无'} → ${reassignForm.toDefect}`
  refresh()
}

function openSign() {
  errorMessage.value = ''
  if (!selectedDefect.value.trim()) {
    errorMessage.value = '先填缺陷登记编号'
    return
  }
  const cred = openReviewCredential(selectedDefect.value.trim(), operator.value.trim() || '复核员')
  lastMessage.value = `凭据 ${cred.credentialId} 已打开，快照 ${cred.photoRefs.length} 张照片`
  refresh()
}

function sign(credentialId: string) {
  errorMessage.value = ''
  const result = signReviewCredential(credentialId, operator.value.trim() || '复核员')
  lastMessage.value = result.message
  if (!result.ok) errorMessage.value = result.message
  refresh()
}

function claim(photoRef: string) {
  errorMessage.value = ''
  const result = claimPhotoEvidence(selectedDefect.value.trim(), photoRef, operator.value.trim() || '复核员')
  lastMessage.value = result.message
  if (!result.ok) errorMessage.value = result.message
  refresh()
}

async function verify(photoRef: string) {
  errorMessage.value = ''
  const target = (verifyTargets.value[photoRef] ?? '').trim()
  if (!target) {
    errorMessage.value = '先填核实到的缺陷登记编号'
    return
  }
  const result = await applyLegacyReassignment({
    opId: `manual:${photoRef}`,
    photoRef,
    toDefect: target,
    source: '人工核实',
  })
  lastMessage.value =
    result.result === '待核' ? `目标 ${target} 无法确定，仍保留原编号待核` : `已核实 ${photoRef} 归属 ${target}`
  refresh()
}

async function lookup() {
  errorMessage.value = ''
  if (!lookupRef.value.trim()) return
  lookupResult.value = await lookupLegacyNumber(lookupRef.value)
}

onMounted(refreshProgress)
</script>

<style scoped>
.evidence-page h3 {
  margin: 22px 0 10px;
  font-size: 16px;
}
.filter-item input {
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
}
.legend-item {
  margin-right: 6px;
}
</style>
