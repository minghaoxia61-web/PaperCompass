import {comparisonRows} from './experimentChecks.js'

const number = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?'
const numbers = new RegExp('^'+number+'(?:\\s*,\\s*'+number+')*$','i')
const metricValues = new RegExp(
  '\\b(ndcg|recall|precision|hr|mrr|auc)(?:\\s*@\\s*([1-9]\\d*))?[\'" ]*[:=]\\s*(?:array\\(\\s*)?(?:\\[([^\\]]+)\\]|('+number+'))(?![\\w.%])','gi')

function commandCutoffs(command) {
  const options = [...command.matchAll(/(?:^|\s)--topks(?:=|\s+)["']?\[([\d,\s]+)\]["']?(?=\s|$)/gi)]
  if(options.length!==1) return []
  const values=options[0][1].split(',').map(s=>s.trim())
  return values.every(v=>/^[1-9]\d*$/.test(v)) ? values : []
}

export function parseRunLog(log,command='') {
  const cutoffs=commandCutoffs(command)
  const rows=[]
  let epoch=''
  let phase=''
  let stageLabel='轮次记录'
  for(const [index,raw] of log.split(/\r?\n/).entries()) {
    const line=raw.replace(/\x1b\[[\d;]*m/g,'')
    const best=/\bbest\b/i.test(line)
    const final=/\b(?:final|last epoch)\b/i.test(line)
    const iteration=line.match(/\b(?:epoch|iter(?:ation)?)\s*[=:#\[ ]*\s*(\d+)/i)?.[1]
    if(iteration!==undefined || best || final) {
      epoch=iteration ?? ''
      phase=''
      stageLabel=best?'最佳':final?'最终':'轮次记录'
    }
    const stage=line.match(/(?:^|[\s\[])(test|validation|valid|val|train)(?=[\s\]:=]|$)/i)?.[1]
    if(stage) phase=stage.toLowerCase()
    for(const match of line.matchAll(metricValues)) {
      const list=(match[3] ?? match[4]).trim()
      if(!numbers.test(list) || /^\s*(?:%|±|\+\/\-)/.test(line.slice(match.index+match[0].length))) continue
      const values=list.split(',').map(s=>s.trim())
      values.forEach((value,i)=>{
        if(!Number.isFinite(Number(value))) return
        const name=match[1].toUpperCase()
        const rankedMetric=!['AUC','MRR'].includes(name)
        const inferred=rankedMetric && cutoffs.length===values.length ? cutoffs[i] : ''
        const k=match[2] || inferred
        if(match[2] && values.length!==1) return
        rows.push({id:[index,match.index,i].join('-'),line:index+1,raw,epoch,phase,
          stage:stageLabel, metric:name+(k?'@'+k:''),value,
          needsCutoff:rankedMetric && !k,cutoffSource:match[2]?'日志':inferred?'运行命令':''})
      })
    }
  }
  return rows
}

export function compareRun(reference,actual) {
  const fields=comparisonRows(reference,actual)
  const comparable=fields.every(r=>r.status==='一致') && !actual.needsCutoff &&
    !['train','validation','valid','val'].includes(actual.phase) &&
    [actual.value,reference.value].every(v=>String(v ?? '').trim()!=='' && Number.isFinite(Number(v)) && Number(v)>=0 && Number(v)<=1)
  return {fields,delta:comparable ? Number((Number(actual.value)-Number(reference.value)).toPrecision(10)) : null}
}
