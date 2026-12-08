import type { EntryRow } from '@/data/types'
import { listRows } from '@/data/local-store'

export const MODULE = 'defect'
export const ENTITY = '缺陷记录'
export const NAME = '缺陷登记'
export const OPERATION_TERM = "登记缺陷"
export const FIELDS = ["发现时间","缺陷部位","严重等级","编号照片","登记编号","负责人","生效版本","附注"]
export const REQUIRED_FIELDS = ["发现时间","缺陷部位","严重等级"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记缺陷": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

// ── 跨模块：缺陷关联照片 ──
export async function getDefectPhotos(defectId: number): Promise<EntryRow[]> {
  const defects = await listRows("defect")
  const defect = defects.find(r => Number(r.id) === defectId)
  if (!defect) return []
  const defectCode = String(defect["登记编号"] ?? "").trim()
  if (!defectCode) return []
  const photos = await listRows("photo")
  // 精确对应登记编号：D1 与 D10 必须分别对应，不按包含关系撮合
  return photos.filter(p => String(p["编号照片"] ?? "").trim() === defectCode)
}

// ── 跨模块：缺陷关联设备 ──
export async function getDefectEquipment(defectId: number): Promise<EntryRow | null> {
  const defects = await listRows("defect")
  const defect = defects.find(r => Number(r.id) === defectId)
  if (!defect) return null
  const location = String(defect["缺陷部位"] ?? "")
  const equipments = await listRows("equipment")
  return equipments.find(e => String(e["设备名称"] ?? "").includes(location.slice(0, 2))) ?? null
}

// ── 缺陷严重等级统计 ──
export async function getDefectSeverityStats(): Promise<{ total: number; serious: number; general: number; pending: number }> {
  const defects = await listRows("defect")
  return {
    total: defects.length,
    serious: defects.filter(d => String(d["严重等级"] ?? "").includes("严重")).length,
    general: defects.filter(d => String(d["严重等级"] ?? "").includes("一般")).length,
    pending: defects.filter(d => d.pending).length,
  }
}
