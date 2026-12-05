import React, {useState} from 'react'
import {savedRuns,compareHistory} from '../lib/runHistory.js'
import {downloadMarkdown,replicationReport,reportFilename} from '../lib/replicationReport.js'

export default function RunHistory({record}) {
  const runs = savedRuns(record)
  const [baseline,setBaseline] = useState('')
  const [comparison,setComparison] = useState('')
  if (!record) return null
  const left = baseline === '' ? runs.length-2 : Number(baseline)
  const right = comparison === '' ? runs.length-1 : Number(comparison)
  const result = runs[left] && runs[right] && left!==right ? compareHistory(runs[left],runs[right]) : null
  const options = runs.map((r,i)=><option key={i} value={i}>第 {i+1} 次 · {r.metric} = {r.value}</option>)
  function downloadReport() {
    downloadMarkdown(reportFilename(record.title), replicationReport(record,left,right))
  }
  return <section className="space-y-2 border-t border-ink/15 pt-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">已保存的运行（{runs.length}）</h3>
      <button type="button" className="text-copper underline" title="导出已保存的运行与当前对比" onClick={downloadReport}>导出 Markdown 报告</button>
    </div>
    {runs.map((r,i)=><details key={i} className="rounded border border-ink/10 p-2">
      <summary>第 {i+1} 次 · {r.dataset || '数据集待补充'} · {r.metric} = {r.value}</summary>
      <div className="mt-2 space-y-1">
        <p>{[r.stage,r.epoch && '第 '+r.epoch+' 轮',r.phase,r.version,r.split,r.protocol].filter(Boolean).join(' · ')}</p>
        {r.command && <p className="break-all">命令 <code>{r.command}</code></p>}
        {r.environment && <p>环境 {r.environment}</p>}
        {[r.result,r.notes].filter(Boolean).map((s,index)=><p key={index} className="whitespace-pre-wrap">{s}</p>)}
        <p>日志第 {r.line} 行</p><pre className="whitespace-pre-wrap break-all">{r.raw}</pre>
      </div>
    </details>)}
    {runs.length>1 && <fieldset className="grid gap-2"><legend>比较两次运行</legend>
      <label>基准运行 <select value={left} onChange={e=>setBaseline(e.target.value)}>{options}</select></label>
      <label>对照运行 <select value={right} onChange={e=>setComparison(e.target.value)}>{options}</select></label>
      <p role="status">{!result?'请选择两次不同的运行。':result.delta!==null
        ? '第 '+(right+1)+' 次减第 '+(left+1)+' 次 = '+result.delta
        : '暂不计算差值。'+result.reasons.join('，')}</p>
    </fieldset>}
  </section>
}
