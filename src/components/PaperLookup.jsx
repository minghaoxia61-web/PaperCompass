import React, {useState} from 'react'
import {actions,useApp} from '../lib/store.jsx'

export default function PaperLookup() {
  const {state,dispatch} = useApp()
  const [query,setQuery] = useState('')
  const [result,setResult] = useState(null)
  const [projectId,setProjectId] = useState('')
  const [pending,setPending] = useState(false)
  const target = state.projects.find(project => project.id === (projectId || state.session.projectId))
    || state.projects[0]
  const receipt = state.session.collectionResult
  const collectedProject = state.projects.find(project=>project.id===receipt?.projectId)

  async function lookup(event) {
    event.preventDefault()
    if (pending || !query.trim()) return
    setPending(true)
    setResult(null)
    try {
      const response = await fetch('/api/papers/lookup', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({query}),
        signal:AbortSignal.timeout(16000),
      })
      setResult(await response.json())
    } catch { setResult({reason:'upstream_unreachable'}) }
    finally { setPending(false) }
  }

  function openResult() {
    dispatch({type:'START_SESSION',papers:[result.paper],source:'lookup',parseResult:{
      rawText:query.trim(), source:'rules', notes:[],
      output:{profile:state.profile,task:{goalType:'explore',searchQuery:query.trim()}},
    }})
  }

  const error = {bad_request:'请输入有效的 DOI、arXiv 链接或完整标题。',not_found:'未找到完全匹配的论文。可以核对标题或改用 DOI。'}
  return <details className="rounded-md border border-ink/15 px-3 py-2 text-sm">
    <summary className="cursor-pointer font-medium">按 DOI、arXiv 或完整标题找论文</summary>
    <form onSubmit={lookup} className="mt-2 flex flex-wrap gap-2">
      <input aria-label="DOI、arXiv 链接或完整标题" className="pc-focus min-w-48 flex-1 rounded border border-ink/15 p-2"
        disabled={pending} maxLength={350} value={query} onChange={event=>{setQuery(event.target.value);setResult(null)}}
        placeholder="例如 https://arxiv.org/abs/2112.08679"/>
      <button type="submit" disabled={pending || !query.trim()} className="text-copper underline disabled:opacity-50">
        {pending ? '查找中…' : '精确查找'}
      </button>
    </form>
    {result && !result.ok && <p className="mt-2 text-ink-soft" role="status">{error[result.reason] || '论文数据源暂不可用，请稍后重试。'}</p>}
    {result?.ok && <div className="mt-2 space-y-2">
      <p role="status"><strong>{result.paper.title}</strong> · {[result.paper.year,result.source].filter(Boolean).join(' · ')}</p>
      {target ? <div className="flex flex-wrap gap-3">
        <select aria-label="精确查找收录课题" value={target.id} onChange={event=>setProjectId(event.target.value)}
          className="max-w-full rounded border border-ink/15 p-1">
          {state.projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
        <button type="button" className="text-copper underline"
          onClick={()=>dispatch({type:'COLLECT_PAPERS',projectId:target.id,paper:result.paper,query:query.trim()})}>收录论文</button>
      </div> : <button type="button" className="text-copper underline" onClick={openResult}>查看论文</button>}
      {collectedProject && receipt.lookupId===result.paper.id && <div className="flex flex-wrap gap-3">
        <p role="status">「{collectedProject.name}」{receipt.added ? '已收录这篇论文' : '已有这篇论文'}。</p>
        {collectedProject.id!==state.session.projectId || state.view==='home' ?
          <button type="button" className="text-copper underline" onClick={()=>dispatch(actions.openProject(collectedProject.id))}>
            打开收录课题
          </button> : null}
      </div>}
    </div>}
  </details>
}
