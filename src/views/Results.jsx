import React, { useMemo, useState } from 'react'
import { useApp, actions, EXAMPLE_FEEDBACK } from '../lib/store.jsx'
import { ALL_PAPERS, runMatchingAgent, runExplanationAgent, extractDataset } from '../lib/agents.js'
import { citationKeys, downloadBibliography } from '../lib/bibliography.js'
import PaperLookup from '../components/PaperLookup.jsx'
import { filterLibrary, filterQuerySource, libraryFilters } from '../lib/libraryFilter.js'
import { rankPapers, STRATEGIES, pickFirstAndAlternates, FEATURE_LABELS, computeRecallSummary, reproEntryFeature, VERIFIED_STATUSES } from '../lib/scoring.js'
import { parseFeedback, sourceBadge } from '../lib/llmParse.js'
import { searchPapers, searchPapersMulti, SEARCH_ERROR_LABEL, searchCacheKey, searchMessage } from '../lib/online.js'
import ExperimentTable from '../components/ExperimentTable.jsx'
import { requestedConditions, conditionOverview, prioritizePapers } from '../lib/experimentChecks.js'
import { buildSearchPlan } from '../lib/searchPlan.js'
import { ConditionLookup, useConditionLookup } from '../components/ConditionLookup.jsx'
import PaperCard from '../components/PaperCard.jsx'
import CompareModal from '../components/CompareModal.jsx'
import { useEvidenceFinder } from '../components/EvidenceFinder.jsx'
import { useEffect, useRef } from 'react'

function CitationCommand({ papers, keys, batch = false }) {
  const input = useRef(null)
  const [feedback, setFeedback] = useState(null)
  const command = '\\cite{' + papers.map(paper => keys.get(paper.id)).join(',') + '}'

  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setFeedback({ command, text: '已复制引用命令。' })
    } catch {
      if (input.current?.value !== command) return
      input.current.focus()
      input.current.select()
      setFeedback({ command, text: '已选中引用命令，可使用系统复制操作。' })
    }
  }

  return <div className="space-y-1 text-xs">
    <label>{batch ? '已勾选论文的 LaTeX 引用' : '当前论文的 LaTeX 引用'}
      <input ref={input} readOnly value={command} onFocus={event => event.target.select()}
        className="pc-focus mt-1 w-full rounded border border-ink/15 p-2 font-mono" />
    </label>
    <div className="flex flex-wrap items-center gap-x-3">
      <button type="button" className="text-copper underline" onClick={copy}>
        {batch ? '复制所选引用' : '复制引用命令'}
      </button>
      <span role="status" className="text-ink-soft">{feedback?.command === command ? feedback.text : ''}</span>
    </div>
  </div>
}

function SourceBadge({ parseResult }) {
  const badge = sourceBadge(parseResult)
  if (!badge) return null
  return (
    <span
      title={badge.title}
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium leading-none ${
        badge.tone === 'good' ? 'bg-verify/10 text-verify border border-verify/25' : 'bg-copper/10 text-copper border border-copper/30'
      }`}
    >
      {badge.label}
    </span>
  )
}

const AGENT_DOTS = ['bg-copper', 'bg-ink', 'bg-verify']

function AgentStrip({ parseNotes, parseSourceResult, matchNotes, explainNotes }) {
  const agents = [
    { name: '需求与反馈解析 Agent', notes: parseNotes, badge: <SourceBadge parseResult={parseSourceResult} /> },
    { name: '论文匹配 Agent', notes: matchNotes },
    { name: '推荐解释 Agent', notes: explainNotes },
  ]
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {agents.map((a, i) => (
          <div
            key={a.name}
            className="inline-flex items-center gap-2 bg-white border border-ink/10 rounded-full px-4 py-2 text-xs text-ink-soft"
          >
            <span className={`w-1.5 h-1.5 rounded-full ${AGENT_DOTS[i]}`} aria-hidden />
            <span className="font-medium text-ink">{a.name.replace(' Agent', '')}</span>
            {a.badge}
          </div>
        ))}
      </div>
      <div className="grid md:grid-cols-3 gap-4 text-xs text-ink-faint">
        {agents.map((a) => (
          <div key={a.name}>
            <div className="font-medium text-ink-soft mb-1">{a.name}</div>
            <ul className="space-y-1 list-disc list-inside leading-relaxed">
              {a.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}

function RankCompare({ prevRanking, currentName, swapExplanations, allVerifiedEvidence }) {
  if (!prevRanking) return null
  const entries = swapExplanations
  if (!entries || entries.length === 0) {
    // 名次未变化也要给出可解释的原因，而不是静默隐藏
    return (
      <div className="rounded-2xl border border-copper/30 bg-copper/[0.06] p-5 text-sm">
        <div className="font-display font-bold text-copper tracking-wide">
          重排对照：{prevRanking.strategyName} → {currentName}
        </div>
        <p className="text-ink-soft mt-2 text-xs leading-relaxed">
          同一候选库、同一特征快照，仅切换排序策略。本轮重排后所有候选名次未发生变化：{allVerifiedEvidence
            ? '候选的各特征分差异与两组权重下的贡献排序一致，策略切换未改变相对名次；收藏、标记已读或跳过论文后，候选资格与特征快照变化会即时反映在排名中。'
            : '本轮候选的官方代码与运行说明证据均未核验（计 0 分），新策略提高其权重暂不产生区分度；打开论文详情核验证据后，名次将随之变化。'}
        </p>
      </div>
    )
  }
  return (
    <div className="rounded-2xl border border-copper/30 bg-copper/[0.06] p-5 text-sm">
      <div className="font-display font-bold text-copper tracking-wide">
        重排对照：{prevRanking.strategyName} → {currentName}
      </div>
      <p className="text-ink-soft mt-1 text-xs">
        同一候选库、同一特征快照，仅切换排序策略。以下名次变化可逐条解释：
      </p>
      <ul className="mt-3 space-y-2">
        {entries.map((s) => (
          <li key={s.paperId + ':' + s.kind} className="flex gap-2.5 items-baseline">
            <span
              className={`shrink-0 font-mono text-[11px] px-2 py-0.5 rounded-full border ${
                s.direction === 'up'
                  ? 'bg-verify/10 text-verify border-verify/25'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {s.from != null ? `第${s.from}名 → 第${s.to}名` : `→ 第${s.to}名`} {s.direction === 'up' ? '↑' : '↓'}
            </span>
            <span className="text-ink-soft text-xs leading-relaxed">{s.text}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function Results({ openPanel }) {
  const { state, dispatch, derived } = useApp()
  const [feedbackText, setFeedbackText] = useState('')
  const [feedbackParsing, setFeedbackParsing] = useState(false)
  const [researching, setResearching] = useState(false)
  const [failedAttempt,setFailedAttempt]=useState(null)
  const requestNumber=useRef(0)
  useEffect(()=>()=>{requestNumber.current++},[])

  const [exportFormat,setExportFormat]=useState('ris')
  const lookup = useConditionLookup()
  const { profile, task, session, feedbackEvents } = state
  const keys=useMemo(()=>exportFormat==='bib' ? citationKeys(session.papers || ALL_PAPERS) : null,[exportFormat,session.papers])
  const [searchQueryDraft, setSearchQueryDraft] = useState(null)
  const [yearFromDraft, setYearFromDraft] = useState(null)
  // 检索词草稿跟随会话初始化
  useEffect(() => {
    setSearchQueryDraft(session.searchQuery || task.searchQuery || null)
    setYearFromDraft(session.yearFrom ?? task.yearFrom ?? null)
  }, [session.searchQuery, session.yearFrom])

  const runSearch = (query, year) => {
    if (!query || researching) return
    setResearching(true)
    const number=++requestNumber.current
    setFailedAttempt(null)
    const sameQuery = query===task.searchQuery
    const dataset = sameQuery ? (task.dataset || extractDataset(query)) : extractDataset(query)
    const supplementalQuery = sameQuery ? task.supplementalQuery :
      buildSearchPlan({text:query,primary:query,dataset}).secondary
    const queries = [...new Set([query, supplementalQuery].filter(Boolean))]
    const request = queries.length > 1
      ? searchPapersMulti({ queries, yearFrom: year })
      : searchPapers({ searchQuery: query, yearFrom: year })
    request.then((r) => {
      if(number!==requestNumber.current) return
      const searchQueries = r.queries || queries.map((q, i) => ({
        query: q,
        ok: i === 0 ? r.ok : false,
        count: r.ok && i === 0 ? (r.papers || []).length : 0,
        reason: i === 0 ? (r.reason ?? null) : 'not_sent',
      }))
      // 检索词变更时同步目标数据集：从新查询文本提取，提取不到则清除旧值（避免绑定行指向过时数据集）
      const nextDataset = dataset || extractDataset(queries.join(' '))
      if (!r.ok || !r.papers?.length) {
        const reason=r.ok ? 'empty_result' : r.reason
        const key=searchCacheKey(queries,year)
        const cached=!r.ok && state.searchCache[key]
        if(cached?.papers?.length && (session.searchQuery!==query || session.yearFrom!==year || !session.papers?.length)) {
          dispatch({type:'REPLACE_PAPERS',papers:cached.papers,searchQuery:query,supplementalQuery,yearFrom:year,
            dataset:nextDataset,source:'cache',cacheTs:cached.ts,searchError:reason,searchQueries:cached.queries,searchPartial:cached.partial})
        } else setFailedAttempt({query,year,reason})
      } else {
        dispatch({type:'REPLACE_PAPERS',papers:r.papers,searchQuery:query,supplementalQuery,yearFrom:year,
          dataset:nextDataset,source:'online',searchQueries,searchPartial:!!r.partial})
      }
      setResearching(false)
    })
  }

  // 反馈解析出主题/年份变化（scope=topic）→ 自动重新联网搜索（同批重排不触发）
  const pendingSearch = useRef(null)
  useEffect(() => {
    const changed = task.searchQuery && (task.searchQuery !== session.searchQuery || task.yearFrom !== session.yearFrom)
    const key = `${task.searchQuery}|${task.yearFrom}`
    if (changed && key !== pendingSearch.current) {
      pendingSearch.current = key
      runSearch(task.searchQuery, task.yearFrom)
    }
  }, [task.searchQuery, task.yearFrom, session.searchQuery, session.yearFrom])
  const ranked = derived?.ranked || []
  // 复现任务首推资格：必须提供已核验的「推荐实验运行入口」
  const reproGate = task.goalType === 'reproduce' ? (item) => reproEntryFeature(item.paper).score === 1 : null
  const { first, alternates, gateApplied, gateFallback } = useMemo(
    () => pickFirstAndAlternates(ranked, 2, reproGate),
    [ranked, task.goalType],
  )

  const matchAgent = useMemo(
    () =>
      runMatchingAgent({
        eligiblePapers: ranked.map((r) => r.paper),
        featureMap: session.featureSnapshot,
        profile,
        readPapers: profile.readIds.map((id) => ALL_PAPERS.find((p) => p.id === id)).filter(Boolean),
      }),
    [ranked, profile],
  )
  const matchInfo = useMemo(
    () => Object.fromEntries(matchAgent.output.matches.map((m) => [m.paperId, m])),
    [matchAgent],
  )

  const explainAgent = useMemo(
    () =>
      runExplanationAgent({
        first,
        alternates,
        prevRanking: derived?.prevRanking || null,
        currentStrategy: task.goalType,
        profile,
        task,
        eligibleCount: derived?.eligibleCount || 0,
        firstGate: reproGate,
        currentFullRanks: Object.fromEntries(ranked.map((r) => [r.paper.id, r.rank])),
        papers: session.papers || ALL_PAPERS,
      }),
    [first, alternates, derived, task, profile, reproGate, ranked],
  )
  const explainByPaper = useMemo(
    () => Object.fromEntries(explainAgent.output.explanations.map((e) => [e.paperId, e])),
    [explainAgent],
  )

  const lastEvent = feedbackEvents[feedbackEvents.length - 1]

  const submitFeedback = async () => {
    if (!feedbackText.trim() || feedbackParsing) return
    setFeedbackParsing(true)
    try {
      const parsed = await parseFeedback({ text: feedbackText, currentTask: task })
      dispatch({
        type: 'APPLY_FEEDBACK_PARSE',
        task: parsed.output.task,
        notes: parsed.notes,
        source: parsed.source,
        sourceReason: parsed.sourceReason,
      })
      setFeedbackText('')
    } finally {
      setFeedbackParsing(false)
    }
  }

  if (!derived) return null

  const sessionPapers = session.papers || ALL_PAPERS

  // 召回过程摘要：候选库 → 硬条件过滤 → 排序取首屏
  const recall = computeRecallSummary({
    papers: sessionPapers,
    readIds: profile.readIds,
    skippedIds: feedbackEvents.filter((e) => e.type === 'skip').map((e) => e.paperId),
    officialCodeOnly: task.officialCodeOnly,
    featureMap: session.featureSnapshot,
  })
  const belowFirstScreen = ranked.slice(3)
  const [selectedId, setSelectedId] = useState(null)
  const [libraryQuery,setLibraryQuery]=useState('')
  const [category,setCategory]=useState('recommended')
  const [querySource,setQuerySource]=useState('all')
  const [exportMessage,setExportMessage]=useState('')
  const [collectionId, setCollectionId] = useState('')
  const hasQuerySources=session.searchQueries?.length>1 &&
    sessionPapers.some(paper=>!paper.collectedFrom && (paper.origRank!=null || paper.supRank!=null))
  const activeSource=hasQuerySources ? querySource : 'all'
  const filtering=category!=='recommended' || activeSource!=='all' || Boolean(libraryQuery.trim())
  function clearFilter() {
    setLibraryQuery('')
    setCategory('recommended')
    setQuerySource('all')
    setExportMessage('')
  }
  const detailRef = useRef(null)
  const currentProject = state.projects.find((project) => project.id === session.projectId)
  const collectionTargets = state.projects.filter(project => project.id !== session.projectId)
  const collectionTarget = collectionTargets.find(project => project.id === (collectionId || session.originProjectId))
    || collectionTargets[0]
  const collectionResult = session.collectionResult
  const collectedProject = state.projects.find(project => project.id === collectionResult?.projectId)
  const conditions = session.papers && session.source !== 'local' ? requestedConditions(task) : []
  const baseOrder = first ? [first, ...ranked.filter((item) => item.paper.id !== first.paper.id)] : ranked
  const papersInOrder = prioritizePapers(baseOrder,conditions)
  const lead = papersInOrder[0]
  // Readers can revisit annotated papers after marking them read or skipping them.
  const eligibleIds=new Set(papersInOrder.map(item=>item.paper.id))
  const archived=category!=='recommended' || libraryQuery.trim()
    ? rankPapers(sessionPapers.filter(p=>!eligibleIds.has(p.id)),session.featureSnapshot,task.goalType) : []
  const visibleItems=filtering
    ? filterQuerySource(filterLibrary([...papersInOrder,...archived],libraryQuery,category,state),activeSource)
    : papersInOrder
  const choosing = Array.isArray(session.exportSelection)
  const checkedIds = new Set(session.exportSelection)
  const paperById = useMemo(() => new Map(sessionPapers.map(paper => [paper.id, paper])), [sessionPapers])
  const exportPapers = choosing
    ? session.exportSelection.map(id => paperById.get(id)).filter(Boolean)
    : visibleItems.map(item => item.paper)
  function updateSelection(ids) {
    setExportMessage('')
    dispatch({type: 'SET_EXPORT_SELECTION', ids})
  }
  function togglePaper(id) {
    updateSelection(checkedIds.has(id) ? session.exportSelection.filter(key => key !== id) : [...checkedIds, id])
  }
  const selected=visibleItems.find(item=>item.paper.id===selectedId)
    || visibleItems.find(item=>item.paper.id===session.selectedId) || visibleItems[0]
  const selectPaper = (paperId) => {
    setSelectedId(paperId)
    dispatch(actions.selectPaper(paperId))
  }
  const favIds = new Set(profile.favoriteIds)
  const { finderStates, findFor, findBatch } = useEvidenceFinder()
  const [showCompare, setShowCompare] = useState(false)
  const compareIds = state.compareIds || []
  const comparePapers = compareIds.map((id) => sessionPapers.find(p=>p.id===id)).filter(Boolean)
  const isOnlineSession = !!session.papers && session.source !== 'local'
  const top8 = papersInOrder.slice(0, 8)
  const anyFinderRunning = Object.values(finderStates).some((s) => s?.phase === 'running')

  // 非首屏论文没有解释 Agent 产出，用特征元数据生成兜底推荐理由
  const fallbackExplanation = (item) => {
    const m = item.features.meta
    const parts = []
    if (m.topicMatched.length) parts.push(`与你的兴趣「${m.topicMatched.join('、')}」匹配`)
    else parts.push('主题相关性在当前候选中相对较低，但综合特征仍有阅读价值')
    parts.push(`难度${m.difficulty.label}，适合${{ beginner: '初学', intermediate: '中级', advanced: '高级' }[profile.techLevel] || '当前'}基础`)
    if (m.code.score === 1) parts.push('官方代码已核验（可打开仓库）')
    else if (m.code.status === '待核验') parts.push('代码状态待核验，暂不计分')
    if (m.run.score === 1) parts.push('有已核验的运行说明')
    return {
      role: null,
      reason: parts.join('；'),
      whyNow: `为什么现在读：建议先读${item.paper.suggestedSection || '正文'}；${item.paper.suggestedNextStep || '结合自身课题整理要点'}。`,
    }
  }
  const checks = Object.fromEntries([...papersInOrder,...archived].map(({paper}) => [paper.id, conditionOverview(paper, conditions)]))
  const completeCount = ranked.filter(({paper}) => checks[paper.id].every((c,i) => !conditions[i].required || c.ok)).length
  const shortList = conditions.length ? papersInOrder.map(item => ({
    paper:item.paper, supported:checks[item.paper.id].filter(c => c.ok).length,
  })).slice(0,3) : []
  const explanationFor = (item) => explainByPaper[item.paper.id] || fallbackExplanation(item)

  const paperList = (
    <ul className="lit-paper-list" aria-label="候选论文">
            {visibleItems.map((item) => {
              const isFavPaper = favIds.has(item.paper.id)
              const hasRepro = VERIFIED_STATUSES.includes(item.paper.reproEntry?.status || '')
              const authors = Array.isArray(item.paper.authors) ? item.paper.authors.join(', ') : item.paper.authors || ''
              const shortAuthors = authors.includes(',') ? authors.split(',')[0].trim() + ' et al.' : authors
              return (
                <li key={item.paper.id}>
                  <div className="flex items-center">
                  {choosing && <label className="cursor-pointer p-3">
                    <input type="checkbox" className="size-4 accent-copper" checked={checkedIds.has(item.paper.id)}
                      aria-label={'勾选导出 ' + item.paper.title} onChange={() => togglePaper(item.paper.id)} />
                  </label>}
                  <button
                    type="button"
                    aria-pressed={selected?.paper.id === item.paper.id}
                    onClick={() => {
                      selectPaper(item.paper.id)
                      if (window.matchMedia('(max-width: 1000px)').matches) {
                        detailRef.current?.scrollIntoView({ block: 'start' })
                      }
                    }}
                  >
                    <span className="lit-paper-title">
                      {item.paper.id === lead?.paper.id && <span className="lit-first">{checks[item.paper.id].some((c,i)=>conditions[i].required && !c.ok) ? "待核对候选" : "首推"}</span>}
                      {isFavPaper && item.paper.id !== first?.paper.id && <span className="lit-badge-fav">已收藏</span>}
                      {!isFavPaper && hasRepro && item.paper.id !== first?.paper.id && <span className="lit-badge-repro">有实验入口</span>}
                      {filtering && profile.readIds.includes(item.paper.id) && <span className="lit-badge-repro">已读</span>}
                      {item.paper.title}
                    </span>
                    <span className="lit-paper-meta">{[item.paper.year, shortAuthors].filter(Boolean).join(' · ')}</span>
                  </button>
                  </div>
                  {item.paper.collectedFrom?.query && <p className="px-3 pb-2 text-xs text-ink-soft">
                    收录自检索「{item.paper.collectedFrom.query}」{item.paper.collectedFrom.yearFrom && ' · '+item.paper.collectedFrom.yearFrom+' 年起'}
                  </p>}
                  {checks[item.paper.id].length > 0 && <div className="flex flex-wrap gap-x-3 pb-2 text-xs">
                    {conditions.map((condition,i)=><ConditionLookup key={condition.key} paper={item.paper} condition={condition} check={checks[item.paper.id][i]} lookup={lookup}/> )}
                  </div>}
                </li>
              )
            })}
          </ul>
  )

  return (
    <div className="lit-results">
      <section className="pc-results lit-library space-y-4" aria-label="文献库">
      <div className="lit-library-bar">
        <h1>{currentProject ? '文献库' : '检索结果'}{currentProject && <small>{currentProject.name}</small>}</h1>
        <span>{filtering ? '课题内 '+sessionPapers.length+' 篇' : '共 '+ranked.length+' 篇'}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" aria-label="在本课题内查找论文" placeholder="在本课题内查标题或作者"
          className="pc-focus min-w-40 flex-1 rounded-md border border-ink/15 px-3 py-2 text-sm" value={libraryQuery}
          onChange={e=>{
            setExportMessage('')
            setLibraryQuery(e.target.value)
            if(category==='recommended' && e.target.value.trim()) setCategory('all')
          }} onKeyDown={e=>{if(e.key==='Escape') clearFilter()}}/>
        <select aria-label="论文浏览范围" value={category} className="rounded-md border border-ink/15 p-2 text-sm"
          onChange={e=>{
            setExportMessage('')
            if(e.target.value==='recommended') clearFilter()
            else setCategory(e.target.value)
          }}>
          <option value="recommended">推荐候选</option>
          {Object.entries(libraryFilters).map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select>
        {hasQuerySources && <select aria-label="按检索来源浏览" className="rounded-md border border-ink/15 p-2 text-sm"
          value={activeSource} onChange={event=>{
            setQuerySource(event.target.value)
            setExportMessage('')
          }}>
          <option value="all">综合排序</option>
          <option value="primary">按主查询顺序</option>
          <option value="supplemental">按补充查询顺序</option>
          {sessionPapers.some(paper=>!paper.collectedFrom && paper.origRank!=null && paper.supRank!=null) &&
            <option value="both">两路均召回</option>}
        </select>}
        <select aria-label="参考文献格式" className="rounded-md border border-ink/15 p-2 text-sm" value={exportFormat}
          onChange={e=>{setExportFormat(e.target.value);setExportMessage('')}}>
          <option value="ris">RIS</option><option value="bib">BibTeX</option>
        </select>
        <button type="button" className="text-sm text-copper underline" aria-pressed={choosing}
          onClick={() => updateSelection(choosing ? null : [])}>{choosing ? '结束并清除勾选' : '勾选导出'}</button>
        <button type="button" disabled={!exportPapers.length} className="text-sm text-copper underline disabled:opacity-40"
          title={choosing ? '导出已勾选的文献' : '导出当前列表中的文献'} onClick={()=>{
            const missing=downloadBibliography(exportPapers,currentProject?.name || '检索结果',exportFormat,keys)
            setExportMessage('已导出 '+exportPapers.length+' 篇文献。'+(missing?'其中 '+missing+' 篇缺少作者信息。':''))
          }}>导出 {exportFormat==='bib'?'BibTeX':'RIS'}（{exportPapers.length}）</button>
        {filtering && <button type="button" className="text-sm text-copper underline" onClick={clearFilter}>返回推荐</button>}
      </div>
      {exportMessage && <p role="status" className="text-xs text-ink-soft">{exportMessage}</p>}
      {collectedProject && !collectionResult.lookupId && <div className="flex flex-wrap gap-2 text-sm">
        <span role="status">「{collectedProject.name}」新增 {collectionResult.added} 篇，已收录 {collectionResult.duplicates} 篇。</span>
        <button type="button" className="text-copper underline" onClick={() => dispatch(actions.openProject(collectedProject.id))}>
          打开收录课题
        </button>
      </div>}
      {currentProject && <PaperLookup/>}
      {choosing && <div className="rounded-md border border-ink/15 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span role="status">已勾选 {exportPapers.length} 篇</span>
          <button type="button" className="text-copper underline disabled:opacity-40"
            disabled={visibleItems.every(item => checkedIds.has(item.paper.id))}
            onClick={() => updateSelection([...checkedIds, ...visibleItems.map(item => item.paper.id)])}>全选当前列表</button>
        </div>
        {exportPapers.length ? <details className="mt-1">
          <summary className="cursor-pointer">查看已勾选论文</summary>
          <ol className="mt-2 space-y-1">{exportPapers.map(paper => <li key={paper.id} className="flex items-baseline justify-between gap-3">
            <span>{paper.title}</span><button type="button" className="shrink-0 text-copper underline"
              aria-label={'移除 ' + paper.title} onClick={() => togglePaper(paper.id)}>移除</button>
          </li>)}</ol>
        </details> : <p className="mt-1 text-ink-soft">勾选论文后，可以换关键词或浏览范围继续添加。</p>}
        {keys && exportPapers.length > 0 && <div className="mt-2">
          <CitationCommand batch papers={exportPapers} keys={keys} />
        </div>}
        {collectionTarget && <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label="收录到哪个课题" value={collectionTarget.id}
            onChange={event => setCollectionId(event.target.value)} className="max-w-full rounded border border-ink/15 p-1">
            {collectionTargets.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          <button type="button" className="text-copper underline disabled:opacity-40" disabled={!exportPapers.length}
            onClick={() => dispatch({type:'COLLECT_PAPERS', projectId:collectionTarget.id, ids:exportPapers.map(paper => paper.id)})}>
            将勾选论文加入课题
          </button>
        </div>}
      </div>}
      {filtering || choosing ? <>
        <p role="status" className="text-sm text-ink-soft">{visibleItems.length ? '找到 '+visibleItems.length+' 篇' : '没有匹配的论文。可以换个关键词或调整浏览范围。'}</p>
        {isOnlineSession && comparePapers.length>=2 && <button type="button" className="text-sm underline" onClick={()=>setShowCompare(true)}>复现对比（{comparePapers.length}/3）</button>}
        {paperList}
      </> : <>
      {conditions.length > 0 && <section className="rounded-xl border border-ink/10 bg-white p-4">
        <h2 className="font-bold">{conditions.some(c=>c.required) ? completeCount+' / '+ranked.length+' 篇覆盖全部必须项' : '按偏好匹配排序'}</h2>
        <div className="mt-2 flex flex-wrap gap-2">{conditions.map(c=>
          <button type="button" key={c.key} aria-pressed={c.required} className="border rounded px-2 py-1 text-xs"
            onClick={()=>dispatch({type:'CONDITION_PRIORITY',key:c.key,required:!c.required})}>
            {c.label} · {c.required?'必须':'偏好'}
          </button>)}</div>
        <ol className="mt-3 divide-y divide-ink/10">
          {shortList.map(({paper,supported}) => <li key={paper.id} className="py-2">
            <button className="text-left font-medium hover:underline" onClick={()=>{
              selectPaper(paper.id)
              if (window.matchMedia('(max-width: 1000px)').matches) detailRef.current?.scrollIntoView({block:'start'})
            }}>{paper.title}</button>
            <div className="text-xs text-ink-soft">{supported}/{conditions.length} 项有依据
              {conditions.map((condition,i)=><ConditionLookup key={condition.key} paper={paper} condition={condition} check={checks[paper.id][i]} lookup={lookup}/> )}
            </div>
          </li>)}
        </ol>
      </section>}
      {/* 联网检索条：实际使用的检索词，用户可修改后检索论文 */}
      {(task.searchQuery || session.searchError || failedAttempt) && (
        <div className="bg-white rounded-2xl border border-ink/10 p-4 space-y-3 shadow-[0_1px_2px_rgba(30,42,68,0.04)]">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-xs text-ink-faint tracking-wide shrink-0">检索词</span>
            <input
              className="pc-focus flex-1 min-w-48 rounded-xl border border-ink/15 bg-white px-3 py-2 text-sm text-ink"
              aria-label="检索词" value={searchQueryDraft ?? ""}
              onChange={(e) => setSearchQueryDraft(e.target.value)}
              placeholder="英文检索词，例如 agentic recommender system"
            />
            <label className="flex items-center gap-1.5 text-xs text-ink-faint shrink-0">
              年份 ≥
              <input
                type="number"
                min={1990}
                max={2030}
                className="pc-focus w-20 rounded-xl border border-ink/15 bg-white px-2 py-2 text-sm text-ink"
                value={yearFromDraft ?? ''}
                onChange={(e) => setYearFromDraft(e.target.value ? Number(e.target.value) : null)}
                placeholder="不限"
              />
            </label>
            <button
              className="px-4 py-2 rounded-full bg-ink text-paper text-sm hover:bg-ink/90 transition disabled:opacity-60"
              disabled={researching || !searchQueryDraft?.trim()}
              onClick={() => runSearch(searchQueryDraft.trim(), yearFromDraft)}
            >
              {researching ? '检索中…' : '检索论文'}
            </button>
            <span className={`text-[11px] px-2 py-1 rounded-full border shrink-0 ${
              session.source === 'online'
                ? 'bg-verify/10 text-verify border-verify/25'
                : session.source === 'cache'
                  ? 'bg-copper/10 text-copper border-copper/30'
                  : 'bg-paper-deep text-ink-faint border-ink/10'
            }`}>
              {session.source === 'online'
                ? '联网检索'
                : session.source === 'cache'
                  ? `缓存结果 · ${session.cacheTs ? new Date(session.cacheTs).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + ' 检索' : '历史检索'}`
                  : ({mixed:'课题文献 · 含联网收录', snapshot:'课题快照', lookup:'精确查找'}[session.source] || '内置演示库')}
            </span>
          </div>
          {/* 本次实际发出的查询与状态：主查询 + 补充查询（限流/失败时降级为仅主查询） */}
          {session.searchQueries?.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {session.searchQueries.map((q, i) => (
                <span key={i} className={`px-2.5 py-1 rounded-full border ${
                  q.ok ? 'bg-verify/10 text-verify border-verify/25' : 'bg-copper/10 text-copper border-copper/30'
                }`}>
                  {i === 0 ? '主查询' : '补充查询'}「{q.query}」{q.ok ? `· ${q.count} 篇` : `· ${q.reason==='not_sent'?'未发送':SEARCH_ERROR_LABEL[q.reason] || '暂不可用'}`}
                  {q.ok && q.provider && ' · '+q.provider}
                </span>
              ))}
              {session.searchPartial && session.searchQueries.length>1 && (
                <span className="text-copper">{session.searchQueries[0].ok ? '补充查询未成功，本次仅展示主查询结果' : '主查询未成功，本次仅展示补充查询结果'}</span>
              )}
            </div>
          )}
          {(failedAttempt || session.searchError) && (
            <div className="flex flex-wrap items-center gap-2 text-xs rounded-xl border border-copper/30 bg-copper/[0.07] text-copper px-3.5 py-2.5">
              <span>{searchMessage(failedAttempt?.query || session.searchQuery,failedAttempt?.reason || session.searchError)}
                {session.source==='cache'?' 当前展示历史快照。':session.source==='local'?' 当前保留内置示例。':' 当前仍展示「'+session.searchQuery+'」的上次结果。'}</span>
              <button
                className="px-3 py-1.5 rounded-full border border-copper/40 hover:bg-copper/10 transition disabled:opacity-60"
                disabled={researching}
                onClick={() => failedAttempt ? runSearch(failedAttempt.query,failedAttempt.year) : runSearch(session.searchQuery, session.yearFrom)}
              >
                重试联网检索
              </button>
            </div>
          )}
        </div>
      )}

      <details className="lit-settings"><summary>阅读目标 · {STRATEGIES[task.goalType].name}</summary>

      <div className="bg-white rounded-2xl border border-ink/10 p-4 flex flex-wrap items-center gap-2 text-sm shadow-[0_1px_2px_rgba(30,42,68,0.04)]">
        <span className="text-ink-faint shrink-0 text-xs tracking-wide">研究方向</span>
        {profile.interests.length === 0 && <span className="text-ink-faint/70">未设置兴趣</span>}
        {profile.interests.map((tag) => (
          <span key={tag} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-ink text-paper text-xs">
            {tag}
            <button
              className="text-paper/60 hover:text-paper transition"
              title="移除该兴趣"
              onClick={() => dispatch(actions.updateProfile({ interests: profile.interests.filter((t) => t !== tag) }))}
            >
              ×
            </button>
          </span>
        ))}
        <select
          className="pc-focus rounded-full border border-ink/15 bg-white px-3 py-1.5 text-xs text-ink"
          value={profile.techLevel}
          onChange={(e) => dispatch(actions.updateProfile({ techLevel: e.target.value }))}
        >
          <option value="beginner">初学</option>
          <option value="intermediate">中级</option>
          <option value="advanced">高级</option>
        </select>
        <label className="flex items-center gap-1.5 text-xs text-ink-soft cursor-pointer">
          <input type="checkbox" className="accent-copper w-3.5 h-3.5" checked={profile.preferIntro} onChange={(e) => dispatch(actions.updateProfile({ preferIntro: e.target.checked }))} />
          入门优先
        </label>
      </div>


      <div className="bg-white rounded-2xl border border-ink/10 p-5 space-y-4 shadow-[0_1px_2px_rgba(30,42,68,0.04)]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <span className="text-xs text-ink-faint tracking-widest">阅读目标</span>
          <div className="flex rounded-full bg-paper-deep border border-ink/10 p-1">
            {Object.values(STRATEGIES).map((s) => (
              <button
                key={s.key}
                className={`px-5 py-1.5 rounded-full text-sm transition ${
                  task.goalType === s.key ? 'bg-ink text-paper shadow-sm' : 'text-ink-soft hover:text-ink'
                }`}
                onClick={() => dispatch(actions.switchStrategy(s.key))}
              >
                {s.name}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-sm text-ink-soft cursor-pointer ml-auto">
            <input
              type="checkbox"
              className="accent-copper w-3.5 h-3.5"
              checked={task.officialCodeOnly}
              onChange={(e) =>
                dispatch({ type: 'APPLY_FEEDBACK_PARSE', task: { ...task, officialCodeOnly: e.target.checked }, notes: e.target.checked ? ['启用硬过滤：只看有官方代码的论文'] : ['取消硬过滤'] })
              }
            />
            只看有官方代码的
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <textarea
            className="pc-focus flex-1 min-h-11 rounded-xl border border-ink/15 bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint/70 focus:outline-none"
            rows={1}
            placeholder="补充反馈，例如：这周想跑通一个 baseline，优先考虑有官方代码和运行说明的论文。"
            value={feedbackText}
            onChange={(e) => setFeedbackText(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              className="px-5 py-2.5 rounded-full bg-ink text-paper text-sm hover:bg-ink/90 transition disabled:opacity-60"
              disabled={feedbackParsing}
              onClick={submitFeedback}
            >
              {feedbackParsing ? '解析反馈中…' : '应用本轮目标'}
            </button>
            <button
              className="px-4 py-2.5 rounded-full border border-ink/15 text-sm text-ink-soft hover:border-copper hover:text-copper transition disabled:opacity-60"
              disabled={feedbackParsing}
              onClick={() => setFeedbackText(EXAMPLE_FEEDBACK)}
              title="填入演示用反馈"
            >
              示例反馈
            </button>
          </div>
        </div>
        {session.feedbackNotes.length > 0 && (
          <ul className="text-xs text-ink-faint list-disc list-inside space-y-0.5">
            {session.feedbackNotes.map((n, i) => (
              <li key={i} className="inline mr-3">
                {n}
                {i === 0 && session.feedbackSource && (
                  <SourceBadge parseResult={{ source: session.feedbackSource, sourceReason: session.feedbackSourceReason }} />
                )}
              </li>
            ))}
          </ul>
        )}

        {/* 权重与 Agent 过程：默认折叠 */}
        <details className="text-xs text-ink-faint border-t border-ink/8 pt-3">
          <summary className="cursor-pointer hover:text-ink-soft transition w-fit">
            排序明细（{Object.entries(STRATEGIES[task.goalType].weights).map(([k, w]) => `${FEATURE_LABELS[k]} ${(w * 100).toFixed(0)}%`).join(' · ')}）
          </summary>
          <div className="mt-3">
            <AgentStrip
              parseNotes={session.parseNotes}
              parseSourceResult={{ source: session.parseSource, sourceReason: session.parseSourceReason }}
              matchNotes={matchAgent.notes}
              explainNotes={explainAgent.notes}
            />
          </div>
        </details>
      </div>
      </details>

      {/* 反馈后的变化：紧贴首推上方，评委无需滚动 */}
      {derived.prevRanking && (
        <RankCompare
          prevRanking={derived.prevRanking}
          currentName={STRATEGIES[task.goalType].name}
          swapExplanations={explainAgent.output.swapExplanations}
          allVerifiedEvidence={sessionPapers.every((p) => p.officialCode?.status !== '待核验')}
        />
      )}
      {gateApplied && gateFallback && (
        <p className="text-xs text-copper px-1">
          当前候选中没有「推荐实验运行入口」已核验的论文，首推按综合匹配分回退展示；勾选反馈或补充论文后将自动恢复资格判断。
        </p>
      )}

      {/* 结果 */}
      {ranked.length === 0 ? (
        <div className="bg-white rounded-2xl border border-ink/10 p-10 text-center space-y-4 shadow-[0_1px_2px_rgba(30,42,68,0.04)]">
          <div className="font-display text-xl font-bold text-ink">没有符合条件的候选论文</div>
          <p className="text-sm text-ink-faint leading-relaxed">
            当前过滤条件下（已读 {profile.readIds.length} 篇{task.officialCodeOnly ? '、硬过滤「只看有官方代码」' : ''}）候选为空。你可以撤销最近一步反馈、取消硬过滤，或在画像中调整兴趣。
          </p>
          <div className="flex justify-center gap-2">
            {feedbackEvents.length > 0 && (
              <button className="px-5 py-2.5 rounded-full border border-ink/15 text-sm text-ink-soft hover:border-copper hover:text-copper transition" onClick={() => dispatch(actions.undo())}>
                撤销最近反馈
              </button>
            )}
            {task.officialCodeOnly && (
              <button
                className="px-5 py-2.5 rounded-full border border-ink/15 text-sm text-ink-soft hover:border-copper hover:text-copper transition"
                onClick={() => dispatch({ type: 'APPLY_FEEDBACK_PARSE', task: { ...task, officialCodeOnly: false }, notes: ['取消硬过滤'] })}
              >
                取消「只看有官方代码」
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {isOnlineSession && (
            <div className="flex flex-wrap items-center gap-2 px-1">
              <button
                className="px-4 py-2 rounded-full text-sm border border-verify/40 text-verify hover:bg-verify/10 transition disabled:opacity-50"
                disabled={anyFinderRunning}
                onClick={() => findBatch(top8)}
              >
                {anyFinderRunning ? '查找证据中…' : '查找复现证据（前 8 篇）'}
              </button>
              <button
                className="px-4 py-2 rounded-full text-sm border border-ink/15 text-ink-soft hover:border-copper hover:text-copper transition disabled:opacity-50"
                disabled={comparePapers.length < 2}
                onClick={() => setShowCompare(true)}
              >
                复现对比（{comparePapers.length}/3）
              </button>
              <span className="text-[11px] text-ink-faint">在论文详情中点「加入复现对比」选择最多 3 篇</span>
            </div>
          )}
          {(() => {
            const prev = session.prevRanking
            if (!prev || !first) return null
            const ranks = prev.fullRanks || prev.ranks || {}
            const beforeFirstId = Object.keys(ranks).find((id) => ranks[id] === 1)
            if (!beforeFirstId || beforeFirstId === first.paper.id) return null
            const beforePaper = sessionPapers.find((p) => p.id === beforeFirstId)
            const reason =
              prev.strategyKey && prev.strategyKey !== task.goalType
                ? `阅读目标切换为「${STRATEGIES[task.goalType].name}」，官方代码与运行说明的权重提高`
                : session.feedbackNotes?.length
                  ? session.feedbackNotes[session.feedbackNotes.length - 1]
                  : '阅读反馈更新了候选资格与排序权重'
            return (
              <p className="text-sm text-copper bg-copper/[0.07] border border-copper/25 rounded-xl px-4 py-2.5 leading-relaxed">
                首推从《{(beforePaper?.title || '').slice(0, 36)}…》换为《{first.paper.title.slice(0, 36)}…》——{reason}。
              </p>
            )
          })()}
          {/* 实际使用的查询：方向偏了可直接改检索词重搜（联网时显示真实检索词；本地库显示库说明） */}
          <p className="text-xs text-ink-faint px-1">
            {session.source === 'online' || session.source === 'cache' ? (
              <>
                实际查询：
                <span className="text-ink-soft font-medium">{session.searchQuery}</span>
                {session.yearFrom ? ` · ${session.yearFrom} 年起` : ''}
                {` · 共 ${ranked.length} 篇`}
              </>
            ) : (
              <>来源 · {({snapshot:'课题快照',mixed:'课题文献 · 含联网收录',lookup:'精确查找'}[session.source] || '内置演示库')} · 共 {ranked.length} 篇</>
            )}
          </p>
          {paperList}
          <details className="bg-white rounded-xl border border-ink/10 p-4"><summary>查看跨论文实验对照示例</summary><ExperimentTable demo /></details>
          <details className="bg-white rounded-2xl border border-ink/10 p-5 text-sm shadow-[0_1px_2px_rgba(30,42,68,0.04)]">
            <summary className="cursor-pointer text-ink-soft font-medium">查看完整候选排名（{ranked.length} 篇）</summary>
            <ol className="mt-4 space-y-1.5 text-xs">
              {ranked.map((r) => (
                <li key={r.paper.id} className="flex gap-2.5 items-baseline">
                  <span className="font-mono w-8 text-ink-faint">#{r.rank}</span>
                  <button className="text-left text-ink hover:text-copper transition" onClick={() => openPanel('detail', r.paper.id)}>
                    {r.paper.title}
                  </button>
                  <span className="ml-auto font-mono text-ink-faint">{(r.score * 100).toFixed(1)} 分</span>
                </li>
              ))}
            </ol>
          </details>
          <div className="flex items-center gap-3 text-sm flex-wrap">
            <span className="text-ink-faint text-xs tracking-wide">
              召回 {recall.total} 篇 → 硬条件过滤后候选 {recall.eligibleCount} 篇 → 首屏展示 {Math.min(3, ranked.length)} 篇
            </span>
            {lastEvent && (
              <button
                className="ml-auto px-4 py-2 rounded-full border border-ink/15 text-xs text-ink-soft hover:border-copper hover:text-copper transition"
                onClick={() => dispatch(actions.undo())}
              >
                撤销上一步（{lastEvent.type === 'favorite' ? '收藏' : lastEvent.type === 'read' ? '已读' : '跳过'}《{
                  sessionPapers.find((p) => p.id === lastEvent.paperId)?.title.slice(0, 24)
                }…》）
              </button>
            )}
          </div>
          <details className="bg-white rounded-2xl border border-ink/10 p-5 text-sm shadow-[0_1px_2px_rgba(30,42,68,0.04)]">
            <summary className="cursor-pointer font-medium text-ink">
              推荐过程拆解：{recall.total} 篇候选 → 过滤 {recall.filtered.length} 篇 → 候选 {recall.eligibleCount} 篇 → 确定性排序取前 {Math.min(3, ranked.length)} 篇
            </summary>
            <div className="mt-4 space-y-4 text-xs">
              <div>
                <div className="font-semibold text-ink-soft mb-1">
                  第 1 步 · {session.source === 'online'
                    ? <>联网召回{session.searchQueries?.length >= 2
                        ? <>：主查询「{session.searchQueries[0].query}」＋补充查询「{session.searchQueries[1].query}」合并去重{session.searchPartial ? '（部分查询成功）' : ''}</>
                        : `：「${session.searchQuery}」`}，去重后 {sessionPapers.length} 篇</>
                    : session.source==='cache' ? `历史检索快照 · ${sessionPapers.length} 篇` : `召回：内置论文库 ${sessionPapers.length} 篇（Agent / Memory / Skill / baseline 方向）`}
                </div>
              </div>
              <div>
                <div className="font-semibold text-ink-soft mb-1">
                  第 2 步 · 硬条件过滤：移除 {recall.filtered.length} 篇
                  （已读 {profile.readIds.length} 篇 · 本轮跳过 {feedbackEvents.filter((e) => e.type === 'skip').length} 篇
                  {task.officialCodeOnly ? ' · 硬过滤「只看有官方代码」' : ''}）
                </div>
                {recall.filtered.length > 0 ? (
                  <ul className="space-y-1 text-ink-faint">
                    {recall.filtered.slice(0, 6).map((f) => (
                      <li key={f.id} className="flex gap-2 items-baseline">
                        <span className="shrink-0 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[11px] font-medium">{f.reason}</span>
                        <button className="text-left text-ink-soft hover:text-copper transition truncate" onClick={() => openPanel('detail', f.id)}>
                          《{f.title}》
                        </button>
                      </li>
                    ))}
                    {recall.filtered.length > 6 && <li className="text-ink-faint/70">…其余 {recall.filtered.length - 6} 篇同理</li>}
                  </ul>
                ) : (
                  <p className="text-ink-faint/70">本轮没有论文被硬条件过滤。</p>
                )}
              </div>
              <div>
                <div className="font-semibold text-ink-soft mb-1">
                  第 3 步 · 确定性排序：候选 {recall.eligibleCount} 篇按「{STRATEGIES[task.goalType].name}」权重打分，取前 {Math.min(3, ranked.length)} 篇进入首屏
                </div>
                {belowFirstScreen.length > 0 && (
                  <div className="space-y-1 text-ink-faint">
                    <div className="text-ink-soft font-medium">未入选首屏的候选（得分低于前三名，可展开完整排名查看）：</div>
                    <ul>
                      {belowFirstScreen.slice(0, 5).map((r) => (
                        <li key={r.paper.id} className="flex gap-2 items-baseline">
                          <span className="font-mono shrink-0 text-[11px]">#{r.rank}</span>
                          <button className="text-left text-ink-soft hover:text-copper transition truncate" onClick={() => openPanel('detail', r.paper.id)}>
                            《{r.paper.title}》
                          </button>
                          <span className="ml-auto font-mono text-[11px] shrink-0">
                            {(r.score * 100).toFixed(1)} 分，低于首屏第 3 名 {(ranked[2]?.score * 100 || 0).toFixed(1)} 分
                          </span>
                        </li>
                      ))}
                      {belowFirstScreen.length > 5 && <li className="text-ink-faint/70">…其余 {belowFirstScreen.length - 5} 篇同理</li>}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </details>
        </div>
      )}
      </>}
      </section>
      <section className="lit-detail" ref={detailRef} aria-label="论文详情">
        <div className="lit-detail-bar"><span>论文详情</span></div>
        {selected && keys && <div className="px-3 py-2 text-xs">
          <CitationCommand papers={[selected.paper]} keys={keys} />
        </div>}
        {selected ? (
          <PaperCard
            key={`${session.projectId || 'session'}:${selected.paper.id}`}
            item={selected}
            role={selected.paper.id === lead?.paper.id && !checks[selected.paper.id].some((c,i)=>conditions[i].required && !c.ok) ? '首推' : null}
            explanation={explanationFor(selected)}
            finderState={finderStates[selected.paper.id]}
            onFindEvidence={findFor}
            inCompare={compareIds.includes(selected.paper.id)}
            onToggleCompare={(id) => dispatch(actions.toggleCompare(id))}
            matchInfo={matchInfo[selected.paper.id]}
            openPanel={openPanel}
            highlight={selected.paper.id === lead?.paper.id && !checks[selected.paper.id].some((c,i)=>conditions[i].required && !c.ok)}
            embedded
          />
        ) : <p className="lit-detail-empty">{filtering?'找到匹配的论文后，可在此查看详情。':'有可推荐的论文时，详情会显示在这里。'}</p>}
      </section>
      {showCompare && comparePapers.length >= 2 && <CompareModal papers={comparePapers} onClose={() => setShowCompare(false)} />}
    </div>
  )
}
