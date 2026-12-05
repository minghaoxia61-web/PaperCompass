import React, { useState } from 'react'
import RunHistory from './RunHistory.jsx'
import RunLogPanel, {reportReference} from './RunLogPanel.jsx'
import { actions, useApp } from '../lib/store.jsx'
import { ALL_PAPERS } from '../lib/agents.js'

const fields = [
  ['dataset', '实际使用的数据集'],
  ['command', '实际运行的命令'],
  ['metric', '评估指标'],
  ['environment', '运行环境'],
  ['result', '实验结果'],
  ['notes', '遇到的问题与下一步'],
]

function ReplicationForm({ paper, record, onSave }) {
  const [draft, setDraft] = useState(record || {})
  const [saved, setSaved] = useState(false)
  const [newRun,setNewRun] = useState(false)
  const [dirty,setDirty] = useState(false)
  function beginRun() {
    setDraft({...draft,metric:'',result:'',notes:'',logImport:{referenceId:draft.logImport?.referenceId,
      reference:draft.logImport?.reference,conditions:{...draft.logImport?.conditions}}})
    setNewRun(true)
    setSaved(false)
  }
  const evidence = record?.evidence ?? (paper?.runInstructions?.summary || paper?.reproEntry?.note)
  const sources = record?.sources ?? [
    { label: '官方仓库', url: paper?.officialCode?.url },
    { label: '运行说明', url: paper?.runInstructions?.url || paper?.reproEntry?.url },
  ]
  return (
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault()
      const values=Object.fromEntries(fields.map(([key]) => [key, (draft[key] || '').trim()]))
      onSave({...values,logImport:draft.logImport?.text ? {
        ...draft.logImport, referenceSnapshot:reportReference(paper,draft.logImport),
      } : null},newRun)
      setNewRun(false)
      setDirty(false)
      setSaved(true)
    }}>
      <p className="font-medium break-words">{record?.title || paper.title}</p>
      {(evidence || sources.some((source) => source.url)) && (
        <section className="rounded-lg border border-ink/10 bg-paper-deep/45 p-3 space-y-2 text-sm">
          <h3 className="font-semibold">论文提供的复现线索</h3>
          {evidence && <p className="whitespace-pre-wrap break-words text-ink-soft">{evidence}</p>}
          <div className="flex flex-wrap gap-4">
            {[...sources, { label: '论文原文', url: record?.paperUrl || paper?.paperUrl }]
              .filter((source) => /^https?:\/\//i.test(source.url || ''))
              .map((source) => <a key={source.label} href={source.url} target="_blank" rel="noreferrer" className="text-copper underline">{source.label} ↗</a>)}
          </div>
        </section>
      )}
      {record?.logImport?.selection && !newRun && <button type="button" className="underline text-sm" disabled={dirty}
        onClick={beginRun}>{dirty?'保存当前更改后可开始下一次运行':'开始下一次运行'}</button>}
      {newRun && <p className="text-sm">新运行沿用上次的命令和实验条件，请核对后粘贴本次日志。</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(([key, label]) => (
          <label key={key} className={`grid gap-1 text-sm ${['command', 'result', 'notes'].includes(key) ? 'sm:col-span-2' : ''}`}>
            {label}
            <textarea
              rows={['command', 'result', 'notes'].includes(key) ? 2 : 1}
              maxLength={4000}
              className="pc-focus w-full resize-y rounded-md border border-ink/15 bg-white px-3 py-2"
              value={draft[key] || ''}
              onChange={(event) => {
                const next={...draft,[key]:event.target.value}
                if(key==='command' && draft.logImport?.useCommand) {
                  next.logImport={...draft.logImport,selectedId:'',selection:null}
                }
                setDirty(true)
                setDraft(next)
                setSaved(false)
              }}
            />
          </label>
        ))}
      </div>
      <RunLogPanel paper={paper || {id:record.paperId,title:record.title}} draft={draft} onChange={logImport=>{
        setDirty(true)
        setDraft({...draft,logImport})
        setSaved(false)
      }}/>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={Boolean((newRun || draft.logImport?.text) && !draft.logImport?.selectedId)} className="lit-primary-link disabled:opacity-50">保存记录</button>
        <span role="status" className="text-sm text-verify">{saved ? '已保存' : ''}</span>
      </div>
      <RunHistory record={record}/>
    </form>
  )
}

export default function ReplicationPanel({ paperId, onClose }) {
  const { state, dispatch } = useApp()
  const [selectedId, setSelectedId] = useState(paperId)
  const records = Object.values(state.replications).sort((a, b) => b.updatedAt - a.updatedAt)
  const paper = (state.session.papers || ALL_PAPERS).find((item) => item.id === selectedId)
  const record = state.replications[selectedId]
  const project = state.projects.find((item) => item.id === state.session.projectId)

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/45 p-4" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="replication-title"
        className="max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-xl bg-paper p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="replication-title" className="text-xl font-bold">复现记录</h2>
            <p className="text-sm text-ink-faint">{project?.name || '当前检索 · 保存为课题后可从课题继续'}</p>
          </div>
          <button type="button" autoFocus onClick={onClose} className="text-sm text-ink-soft hover:text-copper">关闭</button>
        </div>
        {paper || record ? (
          <ReplicationForm
            key={selectedId}
            paper={paper}
            record={record}
            onSave={(fields,newRun) => dispatch(actions.saveReplication(selectedId, fields,newRun))}
          />
        ) : (
          <ul className="divide-y divide-ink/10">
            {records.map((item) => (
              <li key={item.paperId}>
                <button type="button" className="w-full py-3 text-left text-sm hover:text-copper" onClick={() => setSelectedId(item.paperId)}>
                  {item.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
