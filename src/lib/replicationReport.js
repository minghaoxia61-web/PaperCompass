import {compareHistory,savedRuns} from './runHistory.js'
import {compareConditions, comparisonRows, experimentFields, recordedSettings, trainingComparison, trainingFields} from './experimentChecks.js'
import {compareRun} from './runLog.js'

const plain = value => String(value ?? '').replace(/[\r\n]+/g,' ').replace(/[\\`*_{}\[\]<>|#~]/g,'\\$&')

function block(value) {
  const text = String(value)
  const longest = Math.max(0,...Array.from(text.matchAll(/`+/g),m=>m[0].length))
  const fence = '`'.repeat(Math.max(3,longest+1))
  return [fence,text,fence].join('\n')
}

function link(label,url) {
  try {
    const parsed = new URL(url)
    if (['http:','https:'].includes(parsed.protocol)) return '['+plain(label)+'](<'+parsed.href+'>)'
  } catch { /* Older records may have no source address. */ }
  return ''
}

export function reportFilename(title, kind = '复现记录') {
  const part=Array.from(String(title || '论文').replace(/[<>:"/\\|?*\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim()).slice(0,80).join('')
  return kind+' - '+(part || '论文')+'.md'
}

export function downloadMarkdown(filename, content) {
  const url=URL.createObjectURL(new Blob([content],{type:'text/markdown;charset=utf-8'}))
  const anchor=document.createElement('a')
  anchor.href=url
  anchor.download=filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

export function experimentComparisonReport(left, right) {
  const lines = ['# 跨论文实验对照', '', compareConditions(left, right), '']
  for (const [index, row] of [left, right].entries()) {
    lines.push('## 实验 '+(index+1)+' · '+plain(row.paperTitle || row.title), '',
      '原文位置 · '+plain(row.location || '未登记'), '',
      '报告值 · '+plain(row.metric || '指标待核对')+' = '+plain(row.value ?? '未登记'), '',
      link('查看原文', row.url) || '原文链接待补充', '')
  }
  lines.push('## 评测条件', '', '| 条件 | 实验 1 | 实验 2 | 核对结果 |', '| --- | --- | --- | --- |')
  for (const row of comparisonRows(left, right)) {
    lines.push('| '+[row.label, row.left || '未登记', row.right || '未登记', row.status].map(plain).join(' | ')+' |')
  }
  return lines.join('\n')+'\n'
}

export function replicationReport(record,left,right) {
  const runs=savedRuns(record)
  const lines=['# '+plain(record.title)+' · 复现记录','']
  const sources=[link('论文原文',record.paperUrl),...(record.sources || []).map(s=>link(s.label,s.url))].filter(Boolean)
  if(sources.length) lines.push(sources.join(' · '),'')
  if(!runs.length) {
    const labels={dataset:'数据集',command:'运行命令',metric:'指标',environment:'运行环境',result:'实验结果',notes:'笔记'}
    for(const [key,label] of Object.entries(labels)) {
      if(record[key]) lines.push('## '+label,'',block(record[key]),'')
    }
    lines.push('尚无已确认的日志指标。','')
  }
  if(left!==right && runs[left] && runs[right]) {
    const {delta,reasons}=compareHistory(runs[left],runs[right])
    lines.push('## 运行间对比','','基准为第 '+(left+1)+' 次，对照为第 '+(right+1)+' 次。','',
      delta===null ? '暂不计算差值。'+reasons.join('，')+'。'
        : '对照减基准：'+runs[right].value+' − '+runs[left].value+' = '+delta,'')
  }
  for(const [index,r] of runs.entries()) {
    lines.push('## 第 '+(index+1)+' 次运行','','| 实验条件 | 记录值 |','| --- | --- |')
    for(const [key,label] of [...Object.entries(experimentFields), ...recordedSettings(r)]) lines.push('| '+label+' | '+plain(String(r[key] ?? '').trim() || '待核对')+' |')
    lines.push('| 指标值 | '+plain(r.value)+' |','| 轮次 | '+plain(r.epoch || '未记录')+' |',
      '| 阶段 | '+plain([r.phase,r.stage].filter(Boolean).join(' · ') || '待核对')+' |','')
    if(r.needsCutoff || r.cutoffSource) lines.push('截断值 K · '+plain(r.needsCutoff?'待核对':r.cutoffSource),'')
    if (r.reference) {
      const reference = r.reference
      const {fields,delta} = compareRun(reference,r)
      const settings = trainingComparison(reference,r)
      lines.push('### 与论文报告值的对照','',
        [link('论文指标原文',reference.url),link('论文训练设置',reference.trainingUrl)].filter(Boolean).join(' · '),'',
        '| 项目 | 论文报告 | 本次运行 | 核对结果 |','| --- | --- | --- | --- |',
        '| 结果 | '+plain(reference.value)+' | '+plain(r.value)+' | '+(delta==null?'评测口径待核对':'同评测口径下的数值差 '+delta)+' |')
      for (const row of [...fields,...settings]) {
        lines.push('| '+[row.label,row.left || '待核对',row.right || '待核对',row.status].map(plain).join(' | ')+' |')
      }
      lines.push('')
      if (settings.some(row=>row.status!=='一致')) lines.push('训练设置存在差异或待核对项，数值差用于记录本次运行。','')
    } else if (Object.keys(trainingFields).some(key=>r[key])) {
      lines.push('### 训练设置','','| 项目 | 本次运行 |','| --- | --- |')
      for (const [key,label] of Object.entries(trainingFields)) lines.push('| '+label+' | '+plain(r[key] || '待核对')+' |')
      lines.push('')
    }
    for(const [key,label] of [['environment','运行环境'],['command','运行命令'],['result','实验结果'],['notes','笔记']]) {
      if(r[key]) lines.push('### '+label,'',block(r[key]),'')
    }
    lines.push('### 日志第 '+r.line+' 行','',block(r.raw),'')
  }
  return lines.join('\n')
}
