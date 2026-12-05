import { VERIFIED_STATUSES } from './scoring.js'
import { isHumanEvidence } from './evidence.js'

const normalize = (s) => String(s || '').toLowerCase().replace(/[‐‑–]/g, '-').replace(/\s*@\s*/g, '@').trim()
function mentions(text, term) {
  const escaped = normalize(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('(?:^|[^a-z0-9])' + escaped + '(?![a-z0-9])', 'i').test(normalize(text))
}

export function requestedConditions(task) {
  const text = task.text || ''
  const terms = [...new Set((text.match(/(?:ndcg|recall|hr|hit|precision)\s*@\s*\d+|\b(?:AUC|MRR|PyTorch|TensorFlow|JAX)\b/gi) || []).map(normalize))]
  return [(task.officialCodeOnly || Object.hasOwn(task.conditionPriorities || {},'official')) && {field:'official',label:'官方代码'},
    task.goalType==='reproduce' && {field:'run',label:'运行说明'},
    task.dataset && { field: 'dataset', label: task.dataset },
    ...terms.map(label => ({ field: /pytorch|tensorflow|jax/i.test(label) ? 'trainCmd' : 'evalMetric', label }))].filter(Boolean).map(condition => {
    const key = condition.field === 'official' ? 'official' : condition.field + '/' + normalize(condition.label)
    const position = normalize(text).indexOf(normalize(condition.label))
    const before = position >= 0 ? normalize(text).slice(0,position).split(/[，。；,;]/).pop() : ''
    const cues = before.match(/最好|优先|倾向|希望|prefer(?:ably)?|必须|务必|要求|must|require/gi) || []
    const preferred = /^(?:最好|优先|倾向|希望|prefer(?:ably)?)$/i.test(cues.at(-1) || '')
    const model = text.match(/\b(?:NRMS|CROWN|NAML|DIGAT|LSTUR|LightGCN|NGCF|SASRec|NeuMF)\b/i)?.[0]
      || text.match(/(?:模型|model)\s*[=:：]?\s*([A-Za-z][\w.-]+)/i)?.[1]
    const scope = [condition.field==='trainCmd' && task.dataset, model].filter(Boolean)
    const lookupKey = JSON.stringify([key,...scope.map(normalize)])
    return {...condition, key, scope, lookupKey, required:task.conditionPriorities?.[key] ?? !preferred}
  })
}

export function conditionEvidence(paper, conditions) {
  const human = isHumanEvidence(paper)
  const labels = {dataset: '数据集', trainCmd: '训练/评测命令', evalMetric: '评估指标'}
  return conditions.map(({field, label, scope=[], lookupKey}) => {
    if (field === 'run' || field === 'official') {
      const ev = field === 'run' ? paper.reproEntry : paper.officialCode
      const ok = Boolean(ev?.url && VERIFIED_STATUSES.includes(ev.status))
      return {label,ok,quote:ev?.note,url:ok ? ev.url : ''}
    }
    const quote = human
      ? (paper.reproEntry?.note || '').split('｜').find(s => s.startsWith(labels[field] + '：'))
      : paper.autoEvidence?.quotes?.find(q => q.field === field && mentions(q.quote, label))?.quote
    const lookup = paper.conditionLookups?.[lookupKey]
    if (!human && lookup?.supported && lookup.url && !paper.autoEvidence?.conflict) {
      return {label,ok:true,quote:lookup.quote,url:lookup.url,kind:lookup.kind}
    }
    const url = human ? paper.reproEntry?.url : paper.autoEvidence?.sources?.[0]?.url
    const ok = Boolean(url && quote && mentions(quote, label) && scope.every(term=>mentions(quote,term)) && (human ? VERIFIED_STATUSES.includes(paper.reproEntry?.status) : !paper.autoEvidence?.conflict))
    return { label, ok, quote: ok ? quote : '', url: ok ? url : '' }
  })
}

export function conditionOverview(paper, conditions) {
  return conditionEvidence(paper,conditions).map((check,index)=>{
    const condition=conditions[index]
    const mentioned=['dataset','trainCmd','evalMetric'].includes(condition.field) &&
      [paper.title,paper.abstract].some(value=>mentions(value,condition.label))
    return {...check,mentioned:!check.ok && mentioned}
  })
}

export const experimentFields = {dataset:'数据集',version:'数据版本',split:'数据划分',protocol:'评测方式',metric:'指标及截断值'}
export const experimentSettings = {seed:'随机种子',ablation:'消融设置'}
export const trainingFields = {
  trainingEpochs:'训练轮数或预算',
  batchSize:'训练批大小',
  earlyStopping:'早停策略',
}
export function recordedSettings(...rows) {
  return Object.entries(experimentSettings).filter(([key]) =>
    rows.some(row => String(row?.[key] ?? '').trim() !== ''))
}
export function comparisonRows(a,b) {
  return compareFields([...Object.entries(experimentFields), ...recordedSettings(a,b)],a,b)
}

function compareFields(fields,a,b) {
  return fields.map(([key,label])=>{
    const left=String(a[key] ?? '').trim()
    const right=String(b[key] ?? '').trim()
    const status=!left || !right ? '待核对' : normalize(left)===normalize(right) ? '一致' : '不同'
    return {key,label,left,right,status}
  })
}

export function trainingComparison(a,b) {
  return compareFields(Object.entries(trainingFields),a,b)
}

export function compareConditions(a, b) {
  const rows=comparisonRows(a,b)
  const differences=rows.filter(r=>r.status==='不同').map(r=>r.label)
  const missing=rows.filter(r=>r.status==='待核对').map(r=>r.label)
  return [differences.length && ('条件不同 · ' + differences.join('、')), missing.length && ('待核对 · ' + missing.join('、'))].filter(Boolean).join('；') || '已登记的评测条件一致'
}

export function prioritizePapers(ranked, conditions) {
  if (!conditions.length) return ranked
  const weighted = ranked.map(item => {
    const supported = conditionOverview(item.paper,conditions)
    const required = supported.filter((check,i)=>check.ok && conditions[i].required).length
    const hints = supported.filter((check,i)=>check.mentioned && conditions[i].required).length
    return {item,required,total:supported.filter(check=>check.ok).length,hints}
  })
  weighted.sort((a,b)=>b.required-a.required || b.total-a.total ||
    (Number.isFinite(a.item.score) && a.item.score===b.item.score ? b.hints-a.hints : 0))
  return weighted.map(({item})=>item)
}
