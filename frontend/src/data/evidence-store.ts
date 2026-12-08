import { emptyEvidenceState } from '@/domain/evidence'
import type { EvidenceState } from '@/domain/evidence'

// 证据归属迁移的本地持久化：与 entries 一样走 localStorage，刷新/重开都还在。
const EVIDENCE_KEY = 'patrol-notes:evidence'

let cache: EvidenceState | null = null

export function loadEvidenceState(): EvidenceState {
  if (cache) return cache
  if (typeof window !== 'undefined' && window.localStorage) {
    const raw = window.localStorage.getItem(EVIDENCE_KEY)
    if (raw) {
      try {
        cache = { ...emptyEvidenceState(), ...(JSON.parse(raw) as EvidenceState) }
        return cache
      } catch {
        // 数据损坏时回到空状态重迁
      }
    }
  }
  cache = emptyEvidenceState()
  return cache
}

export function saveEvidenceState(state: EvidenceState): void {
  cache = state
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(EVIDENCE_KEY, JSON.stringify(state))
  }
}

export function resetEvidenceState(): EvidenceState {
  const fresh = emptyEvidenceState()
  saveEvidenceState(fresh)
  return fresh
}
