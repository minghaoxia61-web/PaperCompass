import React, {useMemo,useRef,useState} from 'react'
import {parseRunLog,compareRun} from '../lib/runLog.js'
import {publishedRows} from '../lib/experimentSamples.js'
import {experimentFields,experimentSettings,recordedSettings,trainingComparison,trainingFields} from '../lib/experimentChecks.js'

export function reportReference(paper, data) {
  if (data?.referenceId==='manual') return data.reference || null
  if (!paper || !data?.referenceId) return null
  return [...publishedRows(paper),...(paper.experimentRows || [])].find(row=>row.id===data.referenceId) || null
}

export default function RunLogPanel({paper,draft,onChange}) {
  const data=draft.logImport || {}
  const text=data.text || ''
  const box=useRef(null)
  const [visible,setVisible]=useState(50)
  const tooLarge=text.length>100000
  const update=patch=>onChange({...data,...patch})
  const rows=useMemo(()=>tooLarge ? [] : parseRunLog(text,data.useCommand ? draft.command || '' : ''),[text,data.useCommand,draft.command,tooLarge])
  const selected=rows.find(row=>row.id===data.selectedId)
  const sources=[...publishedRows(paper),...(paper.experimentRows || [])]
  const reference=reportReference(paper,data)
  const actual={...data.conditions,dataset:draft.dataset || '',...selected}
  const comparison=selected && reference && compareRun(reference,actual)
  function jump(line) {
    const start=text.split('\n').slice(0,line-1).reduce((n,s)=>n+s.length+1,0)
    box.current.focus()
    box.current.setSelectionRange(start,start+(text.split('\n')[line-1]?.length || 0))
  }
  function select(id) {
    const row=rows.find(r=>r.id===id)
    update({selectedId:id,selection:row})
  }
  return <details className="rounded-lg border border-ink/15 p-3 text-sm" open={text ? true : undefined}>
    <summary className="cursor-pointer font-semibold">导入实验日志</summary>
    <div className="grid gap-3 mt-3">
      <label>训练或评测日志<textarea ref={box} className="block w-full border rounded p-2 font-mono text-xs" rows={4}
        value={text} placeholder="Epoch 5 [test] NDCG@20=0.1547" onChange={e=>update({text:e.target.value,selectedId:'',selection:null})}/></label>
      {text && <><label><input type="checkbox" checked={!!data.useCommand} disabled={!draft.command && !data.useCommand}
        onChange={e=>update({useCommand:e.target.checked,selectedId:'',selection:null})}/> 用上方同一次运行的命令核对截断值 K</label>
      {rows.length>0 ? <fieldset><legend>选择纳入记录的结果</legend>
        <div className="max-h-48 overflow-auto divide-y">{rows.slice(0,visible).map(r=><div key={r.id} className="flex gap-2 items-start py-1">
          <label className="flex-1"><input type="radio" required name="log-row" checked={data.selectedId===r.id} onChange={()=>select(r.id)}/>
            {' '+r.stage+(r.epoch?' · 第 '+r.epoch+' 轮':'')+(r.phase?' · '+r.phase:'')+' · '+r.metric+' = '+r.value}
            {r.needsCutoff?' · K 待核对':r.cutoffSource==='运行命令'?' · K 来自命令':''}</label>
          <button type="button" className="underline" onClick={()=>jump(r.line)}>第 {r.line} 行</button>
        </div>)}</div>{visible<rows.length && <button type="button" className="underline" onClick={()=>setVisible(visible+50)}>再显示 50 项（共 {rows.length} 项）</button>}</fieldset> : <p role="status">{tooLarge?'请截取同一次运行中不超过 10 万字符的日志片段。':'尚未识别到指标值。请核对日志格式，如 NDCG@20=0.1547。'}</p>}
      {selected && <><blockquote className="bg-paper-deep p-2 whitespace-pre-wrap break-all font-mono text-xs">{selected.raw}</blockquote>
        <label>对照的论文报告值<select className="block w-full border rounded p-2" value={data.referenceId || ''} onChange={e=>update({referenceId:e.target.value})}>
          <option value="">仅保存本次运行</option>{sources.map(r=><option key={r.id} value={r.id}>{r.location} · {r.dataset} · {r.metric} = {r.value}</option>)}
          <option value="manual">登记原文报告值</option></select></label>
        {data.referenceId==='manual' && <fieldset className="grid grid-cols-2 gap-2"><legend>论文原文</legend>
          {Object.entries({...experimentFields,...trainingFields,value:'报告数值',url:'原文链接',location:'表号或实验行'}).map(([k,label])=><label key={k}>{label}
            <input className="w-full border rounded p-1" type={k==='url'?'url':k==='value'?'number':'text'} step={k==='value'?'any':undefined}
              required={['value','url','location','dataset','metric'].includes(k)} pattern={k==='url'?'https?://.+':undefined}
              value={data.reference?.[k] || ''} onChange={e=>update({reference:{...data.reference,[k]:e.target.value}})}/></label>)}</fieldset>}
        <fieldset className="grid gap-2"><legend>本次运行条件</legend>
          {['version','split','protocol', ...recordedSettings(reference,data.conditions).map(([key])=>key)].map(k=><label key={k}>{experimentFields[k] || experimentSettings[k]}<input className="block w-full border rounded p-1"
            value={data.conditions?.[k] || ''} onChange={e=>update({conditions:{...data.conditions,[k]:e.target.value}})}/></label>)}</fieldset>
          <details open={Object.keys(trainingFields).some(key=>actual[key] || reference?.[key]) || undefined}>
            <summary className="cursor-pointer">训练设置</summary>
            <fieldset className="grid gap-2 sm:grid-cols-3" aria-label="本次训练设置">
              {Object.entries(trainingFields).map(([key,label])=><label key={key}>{label}
                <input className="block w-full border rounded p-1" value={data.conditions?.[key] || ''}
                  onChange={e=>update({conditions:{...data.conditions,[key]:e.target.value}})}/>
              </label>)}
            </fieldset>
          </details>
          {data.referenceId && <>{comparison && <table className="w-full text-left text-xs"><thead><tr><th>条件</th><th>论文报告</th><th>本次运行</th></tr></thead>
            <tbody>{comparison.fields.map(r=><tr key={r.key}><th>{r.label} · {r.status}</th><td>{r.left || '待核对'}</td><td>{r.right || '待核对'}</td></tr>)}
            <tr><th>数值</th><td>{/^https?:\/\//i.test(reference.url || '')?<a className="underline" href={reference.url} target="_blank" rel="noreferrer">{reference.value} ↗</a>:reference.value}</td><td>{selected.value}</td></tr>
            {trainingComparison(reference,actual).map(r=><tr key={r.key}><th>{r.label} · {r.status}</th><td>{r.left || '待核对'}</td><td>{r.right || '待核对'}</td></tr>)}
            </tbody></table>}
          {reference?.trainingUrl && <a href={reference.trainingUrl} className="text-xs underline" target="_blank" rel="noreferrer">论文训练设置 ↗</a>}
          <p role="status">{comparison?.delta!=null?'同评测口径下的数值差 = '+comparison.delta
            :selected.needsCutoff?'K 待核对，暂不计算差值。':['train','val','valid','validation'].includes(selected.phase)?'所选行来自训练或验证阶段，暂不计算测试差值。':comparison?.fields.every(r=>r.status==='一致')?'请确认两侧数值均采用 0 到 1 的量纲。':'请核对上表的指标和实验条件，条件一致后显示差值。'}</p>
          {comparison?.delta!=null && trainingComparison(reference,actual).some(row=>row.status!=='一致') &&
            <p className="text-xs text-ink-soft">训练设置存在差异或待核对项，数值差用于记录本次运行。</p>}
          </>}</>}
      </>}
    </div>
  </details>
}
