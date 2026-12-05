import React, { useRef, useState } from 'react'
import { useApp } from '../lib/store.jsx'

const evidenceLabels = {paper:'论文报告', run:'运行配置', repository:'仓库资料'}

export function useConditionLookup() {
  const {state,dispatch}=useApp()
  const inFlight=useRef(new Set())
  const [status,setStatus]=useState({})
  const session=state.session
  const requestKey=(paper,condition)=>JSON.stringify([session.projectId,session.startedAt,paper.id,condition.lookupKey])
  async function run(paper,condition) {
    const key=requestKey(paper,condition)
    if(inFlight.current.has(key)) return
    inFlight.current.add(key)
    setStatus(prev=>({...prev,[key]:'查证中…'}))
    const start=Date.now()
    try {
      const response=await fetch('/api/evidence/condition',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({paper:{title:paper.title,authors:paper.authors,year:paper.year,paperUrl:paper.paperUrl,
          externalIds:paper.externalIds,repo:paper.officialCode?.url},condition})})
      const result=await response.json()
      if(!response.ok || !result.ok) throw Error('读取失败，可重试')
      dispatch({type:'CONDITION_RESULT',paperId:paper.id,projectId:session.projectId,startedAt:session.startedAt,
        key:condition.lookupKey,result:{...result,checkedAt:start,elapsedMs:Date.now()-start}})
      setStatus(prev=>({...prev,[key]:''}))
    } catch {
      setStatus(prev=>({...prev,[key]:'查询失败，可重试'}))
    } finally { inFlight.current.delete(key) }
  }
  return {run,statusFor:(paper,condition)=>status[requestKey(paper,condition)]}
}

export function ConditionLookup({paper,condition,check,lookup}) {
  const result=paper.conditionLookups?.[condition.lookupKey]
  const pending=lookup.statusFor(paper,condition)
  const canSearch=['trainCmd','dataset'].includes(condition.field)
  return <span className="inline-block mr-2 align-top">
    {check.ok ? <a className="text-verify underline" title={check.quote} href={check.url} target="_blank" rel="noreferrer">{condition.label} · {evidenceLabels[check.kind] || '有依据'} ↗</a>
      : <span className="text-copper">{condition.label} · {check.mentioned ? '题录提及，待核对' : '待核对'}</span>}
    {!check.ok && canSearch && (!result?.kind || result.sources?.some(s=>s.status==='读取失败') || !result.sources?.length) &&
      <button type="button" aria-label={'查证 '+condition.label+' · '+paper.title} className="ml-1 underline"
        disabled={pending==='查证中…'} onClick={()=>lookup.run(paper,condition)}>{pending || (result?'重查':'查这项')}</button>}
    {result && <details className="mt-1 text-ink-soft"><summary>查看查证记录</summary>
      <p>{result.supported?'找到对应原文':result.quote?'找到相关线索，指定组合仍待核对':'本次未找到对应原文'} · {(result.elapsedMs/1000).toFixed(1)} 秒</p>
      {result.kind && <p>{[evidenceLabels[result.kind],result.location].filter(Boolean).join(' · ')}</p>}
      {result.quote && <blockquote className="whitespace-pre-wrap break-words">{result.quote}</blockquote>}
      {result.url && <a href={result.url} target="_blank" rel="noreferrer" className="underline">查看原文位置 ↗</a>}
      {!result.sources?.length && <p>尚未定位到可查阅的来源。</p>}
      {result.sources?.map(s=><div key={s.url}><a className="underline break-all" href={s.url} target="_blank" rel="noreferrer">{s.url} · {s.status}</a></div>)}
    </details>}
  </span>
}
