import {compareRun} from './runLog.js'

function snapshot(record) {
  const selection = record?.logImport?.selection
  if (!selection) return null
  return {
    ...selection, ...record.logImport.conditions, dataset:record.dataset || '',
    reference:record.logImport.referenceSnapshot ?? (record.logImport.referenceId==='manual' ? record.logImport.reference : null),
    command:record.command || '', environment:record.environment || '',
    result:record.result || '', notes:record.notes || '', savedAt:record.updatedAt,
  }
}

export function savedRuns(record) {
  if (record?.runs) return record.runs
  const legacy = snapshot(record)
  return legacy ? [legacy] : []
}

export function updateRuns(previous,record,newRun) {
  const history = savedRuns(previous)
  const next = snapshot(record)
  if (!next) return history
  const sameInput = previous?.logImport?.text === record.logImport.text &&
    previous?.logImport?.selectedId === record.logImport.selectedId &&
    previous?.command === record.command && previous?.dataset === record.dataset
  if (history.length && sameInput && !newRun) return [...history.slice(0,-1),next]
  return [...history,next]
}

export function compareHistory(left,right) {
  const comparison = compareRun(left,right)
  const missing = comparison.fields.filter(r=>r.status!=='一致').map(r=>r.label+' · '+r.status)
  if(left.needsCutoff || right.needsCutoff) missing.push('K 待核对')
  if(left.phase !== 'test' || right.phase !== 'test') missing.push('两次结果都需有测试阶段标记')
  if(comparison.delta===null && !missing.length) missing.push('请核对数值量纲')
  return {delta:missing.length ? null : comparison.delta, reasons:missing}
}
