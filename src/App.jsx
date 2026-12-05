import React, { useState } from 'react'
import { useApp, actions } from './lib/store.jsx'
import { STRATEGIES } from './lib/scoring.js'
import Home from './views/Home.jsx'
import Results from './views/Results.jsx'
import DetailPanel from './components/DetailPanel.jsx'
import ExplainPanel from './components/ExplainPanel.jsx'
import ProfilePanel from './components/ProfilePanel.jsx'
import ProjectPanel from './components/ProjectPanel.jsx'
import ReplicationPanel from './components/ReplicationPanel.jsx'

export default function App() {
  const { state, dispatch, derived } = useApp()
  const [panel, setPanel] = useState(null) // { kind: 'detail'|'explain'|'profile'|'projects', paperId }

  const openPanel = (kind, paperId = null) => setPanel({ kind, paperId })
  const closePanel = () => setPanel(null)
  const showHome = state.view === 'home' || !state.session.active
  const currentProject = state.projects.find((project) => project.id === state.session.projectId)

  return (
    <div className="pc-page min-h-screen text-ink">
      <header className="pc-header">
        <div className="pc-header-inner">
          <button className="flex items-center gap-3 text-left" onClick={() => dispatch(actions.goHome())}>
            <span className="pc-brand">文献台<span>研究工作台</span></span>

          </button>
          <nav aria-label="工作台" className="pc-nav">
            {state.session.active && (
              <button
                className="text-sm px-4 py-2 rounded-full border border-ink/15 text-ink-soft hover:border-copper hover:text-copper transition-colors"
                onClick={() => openPanel('profile')}
              >
                阅读偏好
              </button>
            )}
            <button
              className="text-sm px-4 py-2 rounded-full border border-ink/15 text-ink-soft hover:border-copper hover:text-copper transition-colors relative"
              onClick={() => openPanel('projects')}
            >
              我的课题{state.projects.length > 0 && <span className="ml-1.5 font-mono text-[11px] text-copper">{state.projects.length}</span>}
            </button>
            <button
              className="text-sm px-4 py-2 rounded-full border border-ink/15 text-ink-soft hover:border-ink/40 transition-colors"
              onClick={() => {
                if (confirm('确定重置示例与画像吗？所有反馈将被清除。')) dispatch(actions.reset())
              }}
            >
              重置
            </button>
          </nav>
        </div>
      </header>

      <div className="lit-shell">
        <aside className="lit-sidebar" aria-label="课题导航">
          <nav>
            <button type="button" aria-current={showHome ? 'page' : undefined} onClick={() => dispatch(actions.goHome())}>
              文献检索
            </button>
            <button type="button" aria-current={!showHome && currentProject ? 'page' : undefined} onClick={() => openPanel('projects')}>
              我的课题
            </button>
          </nav>
          {!showHome && (
            <div className="lit-current">
              <p className="lit-caption">当前课题</p>
              <p className="lit-current-name">{currentProject?.name || '未保存的检索'}</p>
              <p className="lit-caption">当前目标</p>
              <p>{STRATEGIES[state.task.goalType].name}</p>
              {!currentProject && <button type="button" onClick={() => openPanel('projects')}>保存为课题</button>}
              {Object.keys(state.replications).length > 0 && (
                <button type="button" onClick={() => openPanel('replication')}>
                  复现记录（{Object.keys(state.replications).length}）
                </button>
              )}
            </div>
          )}
          {state.projects.length > 0 && (
            <div className="lit-projects">
              <p className="lit-caption">已保存课题</p>
              <ul>
                {state.projects.map((project) => (
                  <li key={project.id}>
                    <button
                      type="button"
                      aria-current={!showHome && currentProject?.id === project.id ? 'true' : undefined}
                      onClick={() => dispatch(actions.openProject(project.id))}
                    >{project.name}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
        <main className={showHome ? 'pc-main lit-home' : 'lit-main'}>
          {showHome ? <Home /> : <Results key={state.session.projectId || state.session.startedAt || 'search'} openPanel={openPanel} />}
        </main>
      </div>

      {panel?.kind === 'detail' && <DetailPanel paperId={panel.paperId} onClose={closePanel} openExplain={openPanel} />}
      {panel?.kind === 'explain' && <ExplainPanel paperId={panel.paperId} onClose={closePanel} />}
      {panel?.kind === 'profile' && <ProfilePanel onClose={closePanel} />}
      {panel?.kind === 'projects' && <ProjectPanel onClose={closePanel} />}
      {panel?.kind === 'replication' && <ReplicationPanel paperId={panel.paperId} onClose={closePanel} />}
      {derived === null && state.view === 'results' && <div className="fixed inset-0 bg-paper" />}
    </div>
  )
}
