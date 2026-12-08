<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">巡检随手记</h1>
      <nav class="nav-list">
        <RouterLink to="/" class="nav-item">
          运营概览
        </RouterLink>
        <RouterLink to="/dashboard" class="nav-item nav-highlight">
          巡检看板
        </RouterLink>
        <RouterLink v-for="item in navModules" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
        <div class="nav-divider"></div>
        <RouterLink to="/evidence" class="nav-item">
          证据归属迁移
        </RouterLink>
        <RouterLink to="/sync" class="nav-item nav-sync">
          <span class="sync-dot" :class="isOnline ? 'online' : 'offline'"></span>
          离线同步
        </RouterLink>
      </nav>

      <!-- 网络状态指示 -->
      <div class="side-footer" :class="statusClass">
        <span class="status-text">{{ statusText }}</span>
      </div>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">巡检员在厂区离线记录设备检查、隐患拍照和读数抄表，回到办公区后核对本机留存的巡检日志。</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useNetworkStatus } from '@/pwa/network-status'

const { status, isOnline } = useNetworkStatus()

const navModules = [
  { label: "巡检区域", path: "/area" },
  { label: "巡检路线", path: "/route" },
  { label: "设备清册", path: "/equipment" },
  { label: "签到记录", path: "/checkin" },
  { label: "读数抄表", path: "/reading" },
  { label: "缺陷登记", path: "/defect" },
  { label: "现场拍照", path: "/photo" },
  { label: "温度记录", path: "/temp" },
  { label: "振动检测", path: "/vibration" },
  { label: "润滑记录", path: "/lubrication" },
  { label: "清洁记录", path: "/clean" },
  { label: "备件核对", path: "/spare" },
  { label: "工具借还", path: "/tool" },
  { label: "随手笔记", path: "/note" },
  { label: "离线草稿", path: "/draft" },
  { label: "日志复核", path: "/review" },
  { label: "巡检日报", path: "/report" },
  { label: "班次交接", path: "/handover" },
  { label: "告警推送", path: "/alert" },
  { label: "巡检汇总", path: "/bundle" },
]

const statusClass = computed(() => ({
  'status-online': isOnline.value,
  'status-offline': !isOnline.value,
  'status-reconnecting': status.value === 'reconnecting',
}))

const statusText = computed(() => {
  switch (status.value) {
    case 'online': return '在线模式'
    case 'offline': return '离线模式'
    case 'reconnecting': return '正在同步…'
    default: return '未知状态'
  }
})
</script>

<style scoped>
.nav-highlight {
  background: rgba(37, 99, 235, 0.08);
  border-left: 3px solid #2563eb;
  font-weight: 600;
}
.nav-divider {
  height: 1px;
  background: #e5e7eb;
  margin: 8px 12px;
}
.nav-sync {
  display: flex !important;
  align-items: center;
  gap: 8px;
}
.sync-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.sync-dot.online { background: #22c55e; }
.sync-dot.offline { background: #ef4444; }
.side-footer {
  margin-top: auto;
  padding: 12px;
  font-size: 12px;
  text-align: center;
  border-top: 1px solid #e5e7eb;
}
.side-footer.status-online { background: #f0fdf4; color: #166534; }
.side-footer.status-offline { background: #fef2f2; color: #991b1b; }
.side-footer.status-reconnecting { background: #fffbeb; color: #92400e; }
.status-text { font-weight: 600; }
</style>