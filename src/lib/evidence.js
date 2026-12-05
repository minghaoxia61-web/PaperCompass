// 复现证据合并规则（纯函数，供 store 与验收脚本共用）
// 原则：人工核验（已登记仓库/已核对运行说明/已实跑）永远优先；自动发现只写入 autoEvidence，
// 无人工记录时才允许自动结果进入排序字段（officialCode/runInstructions/reproEntry）。
import { VERIFIED_STATUSES } from './scoring.js'

// 人工记录判定：显式标记，或兼容旧数据（人工表单写入的「用户补充证据」备注）
export function isHumanEvidence(paper) {
  return paper?.evidenceSource === 'human' || Boolean(paper?.officialCode?.note?.startsWith('用户补充证据'))
}

// 合并自动证据：返回新的论文对象，不修改入参
export function mergeAutoEvidence(paper, evidence) {
  const next = { ...paper }
  // 自动发现始终单独保存，供详情页展示与人工复核
  next.autoEvidence = {
    status: evidence?.status || '待核验',
    quotes: evidence?.quotes || [],
    sources: evidence?.sources || [],
    conflict: evidence?.conflict || null,
    cached: !!evidence?.cached,
    checkedAt: Date.now(),
  }
  // 有人工记录：排序字段一律不动，人工优先
  if (isHumanEvidence(paper)) return next
  if (evidence?.officialCode) next.officialCode = evidence.officialCode
  if (evidence?.evidenceSource === 'auto') next.evidenceSource = 'auto'
  if (evidence?.status === '已核对运行说明') {
    next.runInstructions = evidence.runInstructions
    next.reproEntry = evidence.reproEntry
  } else if (evidence?.status === '找到仓库，缺运行说明' || evidence?.status === '待核验') {
    if (!VERIFIED_STATUSES.includes(paper.reproEntry?.status || '')) {
      next.reproEntry = { status: evidence.status, url: evidence.reproEntry?.url || null, note: evidence.reproEntry?.note || evidence.status }
    }
    if (evidence.status === '找到仓库，缺运行说明' && paper.runInstructions?.status !== '已核验') {
      next.runInstructions = evidence.runInstructions
    }
  }
  return next
}
