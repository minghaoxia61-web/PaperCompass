// 我的课题面板：保存当前检索、打开/删除课题
// 课题 = 检索条件（检索词/年份/目标/策略）+ 候选快照 + 反馈进度（收藏/已读/跳过）+ 笔记
import React, { useRef, useState } from 'react'
import { useApp, actions } from '../lib/store.jsx'
import { STRATEGIES } from '../lib/scoring.js'

import {ALL_PAPERS} from '../lib/agents.js'
import {readProjectBackup,serializeProject} from '../lib/projectBackup.js'

function downloadProject(project) {
  const blob=new Blob([serializeProject(project,ALL_PAPERS)],{type:'application/json;charset=utf-8'})
  const url=URL.createObjectURL(blob)
  const a=document.createElement('a')
  a.href=url
  a.download='文献台 - '+project.name.replace(/[<>:"/\\|?*]/g,' ').slice(0,80)+'.json'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

function fmtTime(ts) {
  return new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export default function ProjectPanel({ onClose }) {
  const { state, dispatch, restoreProject } = useApp()
  const [name, setName] = useState('')
  const fileInput=useRef(null)
  const [message,setMessage]=useState('')
  const [reading,setReading]=useState(false)
  async function restore(event) {
    const file=event.target.files?.[0]
    event.target.value=''
    if(!file) return
    setReading(true)
    setMessage('')
    try {
      const project=readProjectBackup(await file.text())
      const restored=restoreProject(project)
      setMessage('已恢复「'+restored.name+'」，点击打开即可继续。')
    } catch(error) {
      setMessage(error.message || '读取文件失败。')
    } finally { setReading(false) }
  }
  const canSave = state.session.active

  const progressOf = (p) => ({
    fav: p.feedbackEvents.filter((e) => e.type === 'favorite').length,
    note: Object.keys(p.notes || {}).length,
    replication: Object.keys(p.replications || {}).length,
    papers: p.sessionPapers?.length ?? ALL_PAPERS.length,
  })

  return (
    <div className="fixed inset-0 z-40 bg-ink/45 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-3xl bg-paper border border-ink/10 shadow-xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-ink text-xl mt-1">我的课题</h2>
          </div>
          <button className="text-ink-faint hover:text-ink text-xl leading-none px-2" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <div className="rounded-2xl border border-ink/10 bg-paper-deep/50 p-4">
          <div className="text-sm font-medium text-ink">保存当前检索</div>
          {canSave ? (
            <div className="mt-3 flex gap-2">
              <input
                aria-label="课题名称" className="min-w-0 flex-1 rounded-full border border-ink/15 bg-paper px-4 py-2 text-sm focus:outline-none focus:border-copper"
                placeholder="课题名称，如：GUI Agent 方向调研"
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
              />
              <button
                className="px-5 py-2 rounded-full text-sm bg-copper text-paper hover:bg-copper/90 transition shadow-sm"
                onClick={() => {
                  dispatch(actions.saveProject(name))
                  setName('')
                }}
              >
                保存
              </button>
            </div>
          ) : (
            <p className="text-xs text-ink-faint mt-2">检索论文后即可保存为课题。</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={restore}/>
          <button type="button" disabled={reading} className="text-copper underline" onClick={()=>fileInput.current?.click()}>
            {reading?'读取中…':'从文件恢复课题'}
          </button>
          <span role="status">{message}</span>
        </div>
        {state.projects.length === 0 ? (
          <p className="text-sm text-ink-faint text-center py-4">还没有保存的课题。</p>
        ) : (
          <ul className="space-y-3">
            {state.projects.map((p) => {
              const prog = progressOf(p)
              return (
                <li key={p.id} className="rounded-2xl border border-ink/10 bg-paper p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-display font-bold text-ink truncate">{p.name}</div>
                      <div className="text-[11px] text-ink-faint mt-1 flex flex-wrap gap-x-2">
                        <span>{STRATEGIES[p.task.goalType]?.name || '探索方向'}</span>
                        <span>·</span>
                        <span>{prog.papers} 篇候选</span>
                        {p.searchQuery && (
                          <>
                            <span>·</span>
                            <span className="truncate max-w-[200px]">检索：{p.searchQuery}</span>
                          </>
                        )}
                      </div>
                      <div className="text-xs mt-2 flex flex-wrap gap-2">
                        <span className="px-2 py-0.5 rounded-full bg-copper/10 text-copper border border-copper/25">收藏 {prog.fav} 篇</span>
                        <span className="px-2 py-0.5 rounded-full bg-verify/10 text-verify border border-verify/25">笔记 {prog.note} 条</span>
                        {prog.replication > 0 && <span>复现记录 {prog.replication} 条</span>}
                        <span className="px-2 py-0.5 rounded-full bg-paper-deep text-ink-faint border border-ink/10">
                          {{online:'联网检索', cache:'检索缓存', mixed:'含联网收录', snapshot:'课题快照', lookup:'精确查找'}[p.source] || '内置演示库'}
                        </span>
                      </div>
                      <div className="text-[11px] text-ink-faint mt-2">保存于 {fmtTime(p.savedAt)}</div>
                    </div>
                    <div className="shrink-0 flex flex-col gap-2">
                      <button
                        className="px-4 py-1.5 rounded-full text-sm bg-ink text-paper hover:bg-ink/90 transition"
                        onClick={() => {
                          dispatch(actions.openProject(p.id))
                          onClose()
                        }}
                      >
                        打开
                      </button>
                      <button type="button" className="text-sm text-copper underline" onClick={()=>downloadProject(p)}>导出备份</button>
                      <button
                        className="px-4 py-1.5 rounded-full text-sm border border-ink/15 text-ink-faint hover:border-rose-300 hover:text-rose-600 transition"
                        onClick={() => {
                          if (confirm(`删除课题「${p.name}」？其收藏、笔记与复现记录将一并清除。`)) dispatch(actions.deleteProject(p.id))
                        }}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
