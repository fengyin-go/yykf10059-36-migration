<template>
  <section class="page overview-page">
    <header class="page-head">
      <div>
        <h2>运营概览</h2>
        <p class="page-desc">巡检随手记全局运营数据总览</p>
      </div>
    </header>

    <!-- 核心指标卡片 -->
    <div class="stat-row">
      <article class="stat-card" v-for="card in cards" :key="card.label">
        <span class="stat-label">{{ card.label }}</span>
        <strong class="stat-value">{{ card.value }}</strong>
      </article>
    </div>

    <!-- 模块详情表 -->
    <div class="table-scroll" style="margin-top: 24px">
      <table class="data-table">
        <thead>
          <tr>
            <th>模块名称</th>
            <th>记录数</th>
            <th>待处理</th>
            <th>异常</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="mod in modules" :key="mod.name">
            <td>
              <a :href="getModulePath(mod.name)" class="module-link">{{ mod.name }}</a>
            </td>
            <td>{{ mod.created }}</td>
            <td>{{ mod.pending }}</td>
            <td>{{ mod.abnormal }}</td>
            <td>
              <span v-if="mod.abnormal > 0" class="badge badge-danger">需关注</span>
              <span v-else-if="mod.pending > 0" class="badge badge-warning">处理中</span>
              <span v-else class="badge badge-ok">正常</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 桌面端快捷入口 -->
    <div class="quick-links" style="margin-top: 32px">
      <h3>快捷操作</h3>
      <div class="link-grid">
        <a href="/dashboard" class="quick-link-card">
          <strong>巡检看板</strong>
          <span>跨模块进度监控与告警</span>
        </a>
        <a href="/sync" class="quick-link-card">
          <strong>离线同步</strong>
          <span>管理离线队列与网络状态</span>
        </a>
        <a href="/desk/index.html" class="quick-link-card">
          <strong>PWA 桌面版</strong>
          <span>离线现场笔记与拍照</span>
        </a>
        <a href="/evidence" class="quick-link-card">
          <strong>证据归属迁移</strong>
          <span>旧照片编号归属迁移与复核台账</span>
        </a>
        <a href="/checkin" class="quick-link-card">
          <strong>快速签到</strong>
          <span>记录当前位置巡检签到</span>
        </a>
      </div>
    </div>

    <footer class="page-foot">
      <span>运营概览实时刷新 | 共 {{ modules.length }} 个业务模块</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { loadOverview } from '@/api/local-service'

const cards = ref<{ label: string; value: number }[]>([])
const modules = ref<{ name: string; created: number; pending: number; abnormal: number }[]>([])

function getModulePath(name: string): string {
  const map: Record<string, string> = {
    '巡检区域': '/area', '巡检路线': '/route', '设备清册': '/equipment', '签到记录': '/checkin',
    '读数抄表': '/reading', '缺陷登记': '/defect', '现场拍照': '/photo', '温度记录': '/temp',
    '振动检测': '/vibration', '润滑记录': '/lubrication', '清洁记录': '/clean', '备件核对': '/spare',
    '工具借还': '/tool', '随手笔记': '/note', '离线草稿': '/draft', '日志复核': '/review',
    '巡检日报': '/report', '班次交接': '/handover', '告警推送': '/alert', '巡检汇总': '/bundle',
  }
  return map[name] || '/'
}

onMounted(() => {
  const overview = loadOverview()
  cards.value = overview.cards
  modules.value = overview.modules
})
</script>

<style scoped>
.overview-page { padding: 24px; }
.page-desc { color: #6b7280; font-size: 14px; }
.stat-row { display: flex; gap: 16px; flex-wrap: wrap; }
.stat-card { background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px 20px; min-width: 140px; }
.stat-label { font-size: 13px; color: #6b7280; display: block; }
.stat-value { font-size: 28px; font-weight: 700; color: #1f2937; margin-top: 4px; display: block; }
.table-scroll { overflow-x: auto; }
.data-table { width: 100%; border-collapse: collapse; font-size: 14px; }
.data-table th { background: #f3f4f6; padding: 10px 12px; text-align: left; font-weight: 600; border-bottom: 2px solid #e5e7eb; }
.data-table td { padding: 8px 12px; border-bottom: 1px solid #f3f4f6; }
.module-link { color: #2563eb; text-decoration: none; }
.module-link:hover { text-decoration: underline; }
.badge { padding: 2px 8px; border-radius: 12px; font-size: 12px; font-weight: 500; }
.badge-danger { background: #fecaca; color: #991b1b; }
.badge-warning { background: #fed7aa; color: #9a3412; }
.badge-ok { background: #bbf7d0; color: #166534; }
.quick-links h3 { margin-bottom: 12px; }
.link-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
.quick-link-card { display: block; padding: 16px; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; text-decoration: none; transition: border-color 0.2s; }
.quick-link-card:hover { border-color: #2563eb; }
.quick-link-card strong { display: block; color: #1f2937; font-size: 15px; margin-bottom: 4px; }
.quick-link-card span { color: #6b7280; font-size: 13px; }
.page-foot { margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb; color: #9ca3af; font-size: 13px; }
</style>