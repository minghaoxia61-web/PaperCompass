import React, { useState } from 'react'
import { useApp, actions, EXAMPLE_INPUT } from '../lib/store.jsx'
import { TOPIC_TAGS } from '../lib/agents.js'
import { parseProfile } from '../lib/llmParse.js'
import { searchPapersMulti, searchCacheKey, searchMessage } from '../lib/online.js'
import { readProjectBackup } from '../lib/projectBackup.js'
import PaperLookup from '../components/PaperLookup.jsx'
import newsrexBackup from '../../eval/NewsReX-demo.json?raw'
import lightgcnBackup from '../../eval/data/lightgcn-gowalla-project.json?raw'

const NEWSREX_PROJECT_ID = 'demo-newsrex-v1'
const LIGHTGCN_PROJECT_ID = 'demo-lightgcn-gowalla-v1'

const TECH_LEVELS = [
  { key: 'beginner', label: '初学（本科 / 刚入门）' },
  { key: 'intermediate', label: '中级（会深度学习基础）' },
  { key: 'advanced', label: '高级（有较多科研经验）' },
]

export default function Home() {
  const { state, dispatch, restoreProject } = useApp()
  const [text, setText] = useState('')
  const [interests, setInterests] = useState([])
  const [techLevel, setTechLevel] = useState('beginner')
  const [weeklyHours, setWeeklyHours] = useState(5)
  const [preferIntro, setPreferIntro] = useState(false)
  const [preferCode, setPreferCode] = useState(false)
  const [officialCodeOnly, setOfficialCodeOnly] = useState(false)
  const [error, setError] = useState('')
  const [parsing, setParsing] = useState(false)
  const [searching, setSearching] = useState(false)
  const demoProject = state.projects.find(p => p.id === NEWSREX_PROJECT_ID)
  const lightgcnProject = state.projects.find(p => p.id === LIGHTGCN_PROJECT_ID)

  function openDemo(existing, backup, id) {
    try {
      const project = existing || restoreProject(readProjectBackup(backup), id)
      dispatch(actions.openProject(project.id))
    } catch (err) {
      setError(err.message || '案例暂时无法打开。')
    }
  }

  const toggleInterest = (tag) =>
    setInterests((cur) => (cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag]))

  const startSession = async (input, { forceLocal = false } = {}) => {
    setParsing(true)
    dispatch(actions.setParsing(true))
    try {
      // 第 1 步：解析需求（检索词 / 年份限制 / 复现目标）
      const parseResult = await parseProfile(input)
      const task = parseResult.output.task

      // 第 2 步：有检索词则联网召回（主查询 + 补充查询，合并去重）；请求失败时查同条件缓存；内置论文只用于示例入口
      if (task.searchQuery && !forceLocal) {
        setParsing(false)
        setSearching(true)
        dispatch(actions.setParsing(true))
        try {
          const search = await searchPapersMulti({ queries: [task.searchQuery, task.supplementalQuery].filter(Boolean), yearFrom: task.yearFrom })
          const searchQueries = search.queries || [{ query: task.searchQuery, ok: search.ok, count: search.ok ? (search.papers || []).length : 0, reason: search.reason ?? null }]
          if (search.ok && search.papers?.length) {
            dispatch({ type: 'START_SESSION', parseResult, papers: search.papers, source: 'online', searchQueries, searchPartial: !!search.partial })
          } else {
            const reason=search.ok ? 'empty_result' : search.reason
            const key=searchCacheKey([task.searchQuery,task.supplementalQuery],task.yearFrom)
            const cached=!search.ok && state.searchCache[key]
            if(cached?.papers?.length) {
              dispatch({type:'START_SESSION',parseResult,papers:cached.papers,source:'cache',cacheTs:cached.ts,
                searchError:reason,searchQueries:cached.queries,searchPartial:cached.partial})
            } else setError(searchMessage(task.searchQuery,reason))

          }
        } finally {
          setSearching(false)
          dispatch(actions.setParsing(false))
        }
      } else if(forceLocal) {
        dispatch({ type: 'START_SESSION', parseResult, papers: null, source: 'local' })
      } else {
        setError('请补充研究方向、论文标题或英文关键词，再次检索。')
      }
    } finally {
      setParsing(false)
      setSearching(false)
      dispatch(actions.setParsing(false))
    }
  }

  // 一键体验示例：固定走内置演示库（离线可复现，演示与测试稳定），不受联网状态影响
  const startExample = () => {
    if (parsing || searching) return
    setText(EXAMPLE_INPUT.text)
    setError('')
    startSession(EXAMPLE_INPUT, { forceLocal: true })
  }

  const start = () => {
    if (parsing || searching) return
    if (!text.trim() && interests.length === 0) {
      setError('请描述你的研究背景，或在下方勾选研究兴趣。')
      return
    }
    setError('')
    startSession({ text, options: { interests, techLevel, weeklyHours, preferIntro, preferCode, officialCodeOnly } })
  }

  return (
    <div className="pc-workspace">
      <div className="min-w-0">
      <section className="pc-intro">
        <h1>文献检索</h1>
        <p>输入研究问题、论文标题或关键词，联网查找文献。</p>
      </section>

      <section className="pc-search">
        <div className="bg-white rounded-2xl border border-ink/10 shadow-[0_1px_2px_rgba(30,42,68,0.04),0_8px_28px_-12px_rgba(30,42,68,0.12)] p-2 focus-within:border-copper/50 transition-colors">
          <textarea
            className="pc-plain-input w-full min-h-28 rounded-xl px-4 py-3.5 text-[15px] leading-relaxed text-ink placeholder:text-ink-faint/70 bg-transparent resize-none border-0 outline-none focus:outline-none focus:ring-0"
            aria-label="研究问题或关键词" placeholder="例如，2024 年以来有哪些论文用智能体做推荐？"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        {error && <p role="status" className="mt-2 text-sm text-copper">{error}</p>}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            className="px-7 py-3 rounded-full bg-ink text-paper text-[15px] font-medium shadow-sm hover:bg-ink/90 active:scale-[0.98] transition disabled:opacity-60 disabled:active:scale-100"
            disabled={parsing || searching}
            onClick={start}
          >
            检索论文
          </button>
          <button
            className="px-6 py-3 rounded-full border border-ink/25 text-ink text-[15px] font-medium hover:border-copper hover:text-copper active:scale-[0.98] transition disabled:opacity-60 disabled:active:scale-100"
            disabled={parsing || searching}
            onClick={startExample}
          >
            试用示例
          </button>
          <button
            className="px-3 py-3 text-sm text-ink-faint hover:text-ink-soft transition disabled:opacity-60"
            disabled={parsing || searching}
            onClick={() => setText(EXAMPLE_INPUT.text)}
          >
            填入示例
          </button>
          {(parsing || searching) && (
            <span className="inline-flex items-center gap-2 text-sm text-copper">
              <span className="w-3.5 h-3.5 rounded-full border-2 border-copper border-t-transparent animate-spin" />
              {searching ? '正在检索…' : '正在整理检索词…'}
            </span>
          )}
        </div>
      </section>

      <div className="mt-4"><PaperLookup/></div>
      <section className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-ink/15 pt-4">
        <div>
          <h2 className="text-sm font-semibold">复现案例 · NewsReX</h2>
          <p className="text-sm text-ink-soft">从 10 篇新闻推荐论文中，核对 MIND-small 上的 PyTorch 训练命令。</p>
        </div>
        <button type="button" disabled={parsing || searching} onClick={() => openDemo(demoProject, newsrexBackup, NEWSREX_PROJECT_ID)}
          className="text-sm text-copper underline disabled:opacity-50">
          {demoProject ? '继续复现案例' : '打开复现案例'}
        </button>
      </section>
      <section className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink/15 pt-4">
        <div>
          <h2 className="text-sm font-semibold">真实数据实验 · LightGCN / Gowalla</h2>
          <p className="text-sm text-ink-soft">查看 12 轮本地训练的测试日志，以及与论文表 3 的指标和训练设置对照。</p>
        </div>
        <button type="button" disabled={parsing || searching}
          onClick={() => openDemo(lightgcnProject, lightgcnBackup, LIGHTGCN_PROJECT_ID)}
          className="text-sm text-copper underline disabled:opacity-50">
          {lightgcnProject ? '继续查看实跑对照' : '打开实跑对照'}
        </button>
      </section>
      <details className="pc-options"><summary>搜索设置</summary>
      <section className="mt-5">
        <div className="text-xs text-ink-faint tracking-widest mb-3">研究兴趣（可多选）</div>
        <div className="flex flex-wrap gap-2">
          {TOPIC_TAGS.map((tag) => (
            <button
              key={tag}
              onClick={() => toggleInterest(tag)}
              className={`px-4 py-2 rounded-full text-sm transition ${
                interests.includes(tag)
                  ? 'bg-ink text-paper shadow-sm'
                  : 'bg-white text-ink-soft border border-ink/12 hover:border-copper hover:text-copper'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      </section>


      <section className="mt-10 pt-8 border-t border-ink/10">
        <div className="text-xs text-ink-faint tracking-widest mb-5">阅读偏好</div>

        <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5">
          <label className="text-sm text-ink-soft">
            <span className="block mb-1.5">技术水平</span>
            <select
              className="pc-focus w-full rounded-xl border border-ink/15 bg-white px-3 py-2.5 text-sm text-ink"
              value={techLevel}
              onChange={(e) => setTechLevel(e.target.value)}
            >
              {TECH_LEVELS.map((t) => (
                <option key={t.key} value={t.key}>{t.label}</option>
              ))}
            </select>
          </label>
          <label className="text-sm text-ink-soft">
            <span className="block mb-1.5">每周阅读时间</span>
            <select
              className="pc-focus w-full rounded-xl border border-ink/15 bg-white px-3 py-2.5 text-sm text-ink"
              value={weeklyHours}
              onChange={(e) => setWeeklyHours(Number(e.target.value))}
            >
              <option value={3}>3 小时以内</option>
              <option value={5}>3–8 小时</option>
              <option value={10}>8 小时以上</option>
            </select>
          </label>
        </div>

        <div className="mt-6 flex flex-wrap gap-x-8 gap-y-3 text-sm text-ink-soft">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input type="checkbox" className="accent-copper w-4 h-4" checked={preferIntro} onChange={(e) => setPreferIntro(e.target.checked)} />
            希望推荐入门论文
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input type="checkbox" className="accent-copper w-4 h-4" checked={preferCode} onChange={(e) => setPreferCode(e.target.checked)} />
            偏好有代码的论文
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input type="checkbox" className="accent-copper w-4 h-4" checked={officialCodeOnly} onChange={(e) => setOfficialCodeOnly(e.target.checked)} />
            只看有官方代码的论文
          </label>
        </div>
      </section>

      </details>
      </div>
      <aside className="pc-recent" aria-labelledby="recent-projects">
        <h2 id="recent-projects">最近课题</h2>
        {state.projects.length ? (
          <ul>
            {state.projects.slice(0, 4).map((project) => (
              <li key={project.id}>
                <button onClick={() => dispatch(actions.openProject(project.id))}>
                  <span>{project.name}</span><span aria-hidden="true">→</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>搜索后，可以把论文和阅读进度保存为课题。</p>
        )}
      </aside>
    </div>
  )
}
