import { searchCacheKey } from './online.js'
import { restoredProject } from './projectBackup.js'
// PaperCompass 全局状态：Memory（画像/反馈事件）+ 会话（候选与特征快照）
// 状态存浏览器 localStorage，刷新可恢复；一键重置回到初始态。
import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef } from 'react'
import { computeFeatures, filterEligible, rankPapers, STRATEGIES } from './scoring.js'
import { ALL_PAPERS } from './agents.js'
import { updateRuns } from './runHistory.js'
import { mergeAutoEvidence } from './evidence.js'

const STORAGE_KEY = 'papercompass-state-v1'

// 一键体验示例（演示脚本 0:00 场景）
export const EXAMPLE_INPUT = {
  text: '我刚进入推荐系统课题组，会 Python 和基础深度学习，想了解 Memory 机制和多智能体在推荐中的应用。',
  options: {
    interests: ['Memory in Recommendation Agents', '多智能体推荐系统'],
    techLevel: 'beginner',
    preferIntro: true,
    goalType: 'explore',
  },
}

// 第二轮反馈示例（演示脚本 0:35 场景）
export const EXAMPLE_FEEDBACK = '这周想跑通一个 baseline，优先考虑有官方代码和运行说明的论文。'

export const SKIP_REASONS = ['太难了', '数学太重', '没有代码', '不感兴趣', '先读别的']

const initialState = {
  view: 'home',
  parsing: false, // 阶段二：异步解析进行中
  profile: {
    interests: [],
    techLevel: 'beginner',
    preferIntro: false,
    weeklyHours: 5,
    readIds: [],
    favoriteIds: [],
  },
  task: { goalType: 'explore', text: '', officialCodeOnly: false, preferCode: false },
  feedbackEvents: [], // { id, paperId, type: 'favorite'|'read'|'skip', reason, ts }
  session: {
    active: false,
    candidateIds: [],
    featureSnapshot: {},
    prevRanking: null, // { strategyKey, strategyName, ranks(首屏), fullRanks, currentFullRanks }
    lastStrategy: 'explore',
    parseNotes: [],
    parseSource: 'rules', // 'llm' | 'rules'：解析来源徽章
    parseSourceReason: null,
    feedbackNotes: [],
    feedbackSource: null,
    lastRound: null, // { round, strategyKey, ts }
  },
  notes: {}, // 会话级笔记 { paperId: text }
  replications: {},
  compareIds: [], // 复现对比选择（最多 3 篇）
  searchCache: {}, // 联网检索缓存 { 'query|year': { papers, ts } }
  projects: [], // 已保存课题 [{ id, name, savedAt, profile, task, sessionPapers, source, searchQuery, yearFrom, featureSnapshot, feedbackEvents, notes }]
}

function papersOf(state) {
  return state.session.papers || ALL_PAPERS
}

function validExportSelection(ids, papers) {
  if (!Array.isArray(ids)) return null
  const available = new Set(papers.map(paper => paper.id))
  return [...new Set(ids)].filter(id => available.has(id))
}

function collectionKeys(paper) {
  const doi = paper.externalIds?.DOI || paper.doi || paper.paperUrl?.match(/doi\.org\/(10\..+)/i)?.[1]
  const arxiv = paper.externalIds?.ArXiv || paper.paperUrl?.match(/arxiv\.org\/(?:abs|pdf|html)\/([^?#]+)/i)?.[1]
    || doi?.match(/^10\.48550\/arxiv\.(.+)$/i)?.[1]
  const canonical = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'')
  const author = canonical(Array.isArray(paper.authors) ? paper.authors[0] : paper.authors?.split(',')[0])
  const title = canonical(paper.title)
  return [
    'id:' + paper.id,
    doi && 'doi:' + doi.toLowerCase(),
    arxiv && 'arxiv:' + String(arxiv).toLowerCase().replace(/\.pdf$/, '').replace(/v\d+$/, ''),
    title && author && 'title-author:' + title + ':' + author,
  ].filter(Boolean)
}

function snapshotFeatures(profile, papers = ALL_PAPERS) {
  const map = {}
  for (const p of papers) map[p.id] = computeFeatures(p, profile)
  return map
}

// 用户在详情页补充复现证据：登记仓库链接；运行说明位置 + 训练/评测命令补齐后才获得复现首推资格
// level: 'checked'（已核对运行说明）| 'ran'（已实跑）
function applyEvidence(paper, ev) {
  const now = new Date().toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const detail = [ev.dataset && '数据集：' + ev.dataset, ev.trainCmd && '训练/评测命令：' + ev.trainCmd, ev.metric && '评估指标：' + ev.metric]
    .filter(Boolean)
    .join('｜')
  // 复现资格门槛：仓库已登记 + 运行说明位置 + 训练/评测命令，三者齐全才算核验完成
  const complete = Boolean(ev.runUrl && ev.trainCmd)
  const runStatus = complete ? (ev.level === 'ran' ? '已实跑' : '已核对运行说明') : '已登记仓库'
  const url = ev.runUrl || ev.codeUrl
  return {
    ...paper,
    evidenceSource: 'human', // 人工核验标记：自动证据不得覆盖本记录（见 lib/evidence.js）
    officialCode: { status: '已核验', url: ev.codeUrl, note: `用户补充证据 · ${now}` },
    runInstructions: { status: runStatus, url, summary: ev.summary || detail },
    reproEntry: { status: runStatus, url, note: detail || `仓库已登记，运行说明与实验命令待补充 · ${now}` },
  }
}

function currentEligible(state) {
  const skippedIds = state.feedbackEvents.filter((e) => e.type === 'skip').map((e) => e.paperId)
  return filterEligible(papersOf(state), {
    readIds: state.profile.readIds,
    skippedIds,
    officialCodeOnly: state.task.officialCodeOnly,
    featureMap: state.session.featureSnapshot,
  })
}

function computeRanking(state, strategyKey = state.task.goalType) {
  const eligible = currentEligible(state)
  return rankPapers(eligible, state.session.featureSnapshot, strategyKey)
}

function capturePrevRanking(state) {
  const ranked = computeRanking(state, state.session.lastStrategy)
  return {
    strategyKey: state.session.lastStrategy,
    strategyName: STRATEGIES[state.session.lastStrategy].name,
    firstId: ranked[0]?.paper.id ?? null,
    ranks: Object.fromEntries(ranked.slice(0, 3).map((r) => [r.paper.id, r.rank])),
    fullRanks: Object.fromEntries(ranked.map((r) => [r.paper.id, r.rank])),
    currentFullRanks: null,
  }
}

function reducer(state, action) {
  switch (action.type) {
    case 'START_SESSION': {
      const { parseResult, papers = null, source = 'local', searchError = null, searchQueries = null, searchPartial = false } = action
      const profile = parseResult.output.profile
      const task = parseResult.output.task
      const sessionPapers = papers || null
      const searchKey = searchCacheKey([task.searchQuery,task.supplementalQuery],task.yearFrom)
      const searchCache = sessionPapers?.length && source === 'online'
        ? { ...state.searchCache, [searchKey]: { papers: sessionPapers, queries:searchQueries, partial:searchPartial, ts: Date.now() } }
        : state.searchCache
      const s = {
        ...state,
        view: 'results',
        profile,
        task: { ...task, text: parseResult.rawText || task.text },
        feedbackEvents: [],
        notes: {},
        replications: {},
        searchCache,
        session: {
          active: true,
          startedAt: Date.now(),
          projectId: null, // 新会话不属于任何课题；可另存为新课题
          papers: sessionPapers,
          source,
          searchQuery: task.searchQuery || null,
          yearFrom: task.yearFrom || null,
          searchQueries, // 本次实际发出的查询与状态 [{ query, ok, count, reason }]（补充查询限流等降级信息）
          searchPartial, // true = 补充查询失败，仅返回主查询结果
          searchError,
          cacheTs: action.cacheTs ?? null,
          candidateIds: (sessionPapers || ALL_PAPERS).map((p) => p.id),
          featureSnapshot: snapshotFeatures(profile, sessionPapers || ALL_PAPERS),
          prevRanking: null,
          lastStrategy: task.goalType,
          parseNotes: parseResult.notes,
          parseSource: parseResult.source || 'rules',
          parseSourceReason: parseResult.sourceReason || null,
          feedbackNotes: [],
          feedbackSource: null,
          selectedId: null, // 新会话从首推开始
          lastRound: { round: 1, strategyKey: task.goalType, ts: Date.now() },
        },
        parsing: false,
      }
      return s
    }
    case 'REPLACE_PAPERS': {
      // 联网搜索：成功则替换候选集并写入缓存；失败则保留检索上下文（检索词/年份/当前课题与候选），仅记录错误
      const { papers, searchQuery, yearFrom, dataset, searchError = null, source = 'online', cacheTs = null, searchQueries = null, searchPartial = false } = action
      if (!papers?.length) return state
      const supplementalQuery=action.supplementalQuery ?? null
      const searchKey = searchCacheKey([searchQuery,supplementalQuery],yearFrom)
      const refresh=Boolean(state.session.papers && state.session.searchQuery===searchQuery &&
        state.session.yearFrom===yearFrom && (state.session.searchQueries?.[1]?.query ?? state.task.supplementalQuery ?? null)===supplementalQuery)
      const prior=new Map(refresh ? state.session.papers.map(p=>[p.id,p]) : [])
      const refreshedPapers=papers.map(p=>{
        const old=prior.get(p.id)
        if(!old) return p
        const next={...p}
        for(const key of ['experimentRows','conditionLookups','autoEvidence','evidenceSource']) {
          if(old[key]!=null) next[key]=old[key]
        }
        if(old.autoEvidence || old.evidenceSource) {
          for(const key of ['officialCode','runInstructions','reproEntry']) if(old[key]) next[key]=old[key]
        }
        return next
      })
      return {
        ...state,
        task: { ...state.task, searchQuery, supplementalQuery, yearFrom, ...(dataset !== undefined ? { dataset } : {}) },
        feedbackEvents: refresh ? state.feedbackEvents : [],
        notes: refresh ? state.notes : {},
        replications: refresh ? state.replications : {},
        searchCache: source === 'cache' ? state.searchCache : { ...state.searchCache, [searchKey]: { papers, queries:searchQueries, partial:searchPartial, ts:Date.now() } },
        session: {
          ...state.session,
          startedAt: Date.now(),
          projectId: null, // 新搜索 = 新会话，可另存为新课题
          originProjectId: state.session.projectId ?? state.session.originProjectId,
          collectionResult: null,
          papers: refreshedPapers,
          exportSelection: refresh ? validExportSelection(state.session.exportSelection, refreshedPapers) : null,
          source,
          cacheTs,
          searchQuery,
          yearFrom,
          searchError,
          searchQueries, // 更新本次实际发出的查询状态条（改检索词重搜时同步）
          searchPartial,
          candidateIds: papers.map((p) => p.id),
          featureSnapshot: snapshotFeatures(state.profile, refreshedPapers),
          prevRanking: null,
          lastStrategy: state.task.goalType,
          feedbackNotes: [],
          lastRound: { round: 1, strategyKey: state.task.goalType, ts: Date.now() },
          selectedId: null, // 新搜索从首推开始
        },
      }
    }
    case 'SET_PARSING': {
      return { ...state, parsing: Boolean(action.value) }
    }
    case 'SWITCH_STRATEGY': {
      const to = action.to
      if (!state.session.active || to === state.task.goalType) return state
      const prevRanking = capturePrevRanking(state)
      const round = (state.session.lastRound?.round || 1) + 1
      return {
        ...state,
        task: { ...state.task, goalType: to },
        session: {
          ...state.session,
          prevRanking: { ...prevRanking, currentFullRanks: null },
          lastStrategy: state.task.goalType,
          lastRound: { round, strategyKey: to, ts: Date.now() },
          feedbackNotes: [],
        },
      }
    }
    case 'APPLY_FEEDBACK_PARSE': {
      const { task, notes } = action
      const strategyChanged = task.goalType !== state.task.goalType
      const hardChanged = task.officialCodeOnly !== state.task.officialCodeOnly
      let prevRanking = state.session.prevRanking
      let lastStrategy = state.session.lastStrategy
      if (strategyChanged) prevRanking = capturePrevRanking(state)
      if (hardChanged) prevRanking = null // 候选集合变化，前后名次不可直接对照
      const round = strategyChanged || hardChanged ? (state.session.lastRound?.round || 1) + 1 : state.session.lastRound?.round || 1
      return {
        ...state,
        task: { ...state.task, ...task },
        session: {
          ...state.session,
          prevRanking,
          lastStrategy: strategyChanged ? state.task.goalType : lastStrategy,
          feedbackNotes: notes,
          feedbackSource: action.source || 'rules',
          feedbackSourceReason: action.sourceReason || null,
          lastRound: { round, strategyKey: task.goalType, ts: Date.now() },
        },
      }
    }
    case 'FEEDBACK': {
      const { paperId, feedbackType, reason = null } = action
      const eventId = `${feedbackType}:${paperId}`
      if (state.feedbackEvents.some((e) => e.id === eventId)) return state // 事件去重
      const events = [...state.feedbackEvents, { id: eventId, paperId, type: feedbackType, reason, ts: Date.now() }]
      let profile = state.profile
      if (feedbackType === 'read') profile = { ...profile, readIds: [...new Set([...profile.readIds, paperId])] }
      if (feedbackType === 'favorite') profile = { ...profile, favoriteIds: [...new Set([...profile.favoriteIds, paperId])] }
      // 反馈改变候选资格时，前后名次不再可比
      const affectsEligibility = feedbackType === 'read' || feedbackType === 'skip'
      // 打开的课题自动保存进度（收藏/已读/跳过 + 画像中的 readIds/favoriteIds，保证重开时已读论文仍被过滤）
      const projects = state.session.projectId
        ? state.projects.map((p) => (p.id === state.session.projectId ? { ...p, profile, feedbackEvents: events } : p))
        : state.projects
      return {
        ...state,
        profile,
        feedbackEvents: events,
        projects,
        session: affectsEligibility ? { ...state.session, prevRanking: null } : state.session,
      }
    }
    case 'UNDO': {
      if (state.feedbackEvents.length === 0) return state
      const events = state.feedbackEvents.slice(0, -1)
      const removed = state.feedbackEvents[state.feedbackEvents.length - 1]
      let profile = state.profile
      if (removed.type === 'read') profile = { ...profile, readIds: profile.readIds.filter((id) => id !== removed.paperId) }
      if (removed.type === 'favorite') profile = { ...profile, favoriteIds: profile.favoriteIds.filter((id) => id !== removed.paperId) }
      const projects = state.session.projectId
        ? state.projects.map((p) => (p.id === state.session.projectId ? { ...p, profile, feedbackEvents: events } : p))
        : state.projects
      return { ...state, profile, feedbackEvents: events, projects, session: { ...state.session, prevRanking: null } }
    }
    case 'UPDATE_PROFILE': {
      // 用户在结果页确认/修正画像：重新生成特征快照，名次对照清空
      const profile = { ...state.profile, ...action.patch }
      return {
        ...state,
        profile,
        session: {
          ...state.session,
          featureSnapshot: snapshotFeatures(profile, papersOf(state)),
          prevRanking: null,
        },
      }
    }
    case 'UPDATE_NOTE': {
      const { paperId, text } = action
      const notes = { ...state.notes }
      const trimmed = (text || '').trim()
      if (trimmed) notes[paperId] = trimmed
      else delete notes[paperId]
      // 打开的课题自动保存笔记
      const projects = state.session.projectId
        ? state.projects.map((p) => (p.id === state.session.projectId ? { ...p, notes } : p))
        : state.projects
      return { ...state, notes, projects }
    }
    case 'APPLY_AUTO_EVIDENCE': {
      const { paperId, evidence } = action // evidence 来自 /api/evidence/find
      if (!state.session.active || !evidence) return state
      if (!state.session.papers) return state // 本地演示库为共享数据，不支持自动证据就地修改
      const papers = papersOf(state)
      const target = papers.find((p) => p.id === paperId)
      if (!target) return state
      // 人工核验与自动发现分别保存：有人工记录时自动结果只进 autoEvidence，排序字段保持人工记录
      const next = mergeAutoEvidence(target, evidence)
      const nextPapers = papers.map((p) => (p.id === paperId ? next : p))
      const featureSnapshot = { ...state.session.featureSnapshot, [paperId]: computeFeatures(next, state.profile) }
      const sessionPapers = state.session.papers ? nextPapers : null // 本地演示库为共享数据，不就地修改
      const projects = state.session.projectId && sessionPapers
        ? state.projects.map((p) => (p.id === state.session.projectId ? { ...p, sessionPapers, featureSnapshot } : p))
        : state.projects
      return { ...state, session: { ...state.session, papers: sessionPapers, featureSnapshot }, projects }
    }
    case 'CONDITION_PRIORITY': {
      const task = {...state.task, conditionPriorities:{
        ...state.task.conditionPriorities, [action.key]:action.required,
      }}
      if (action.key === 'official') task.officialCodeOnly = false
      const projects = state.projects.map(p => p.id === state.session.projectId ? {...p,task} : p)
      return {...state,task,projects}
    }
    case 'CONDITION_RESULT':
    case 'UPDATE_EXPERIMENT_ROW':
    case 'ADD_EXPERIMENT_ROWS': {
      const current = state.session.papers
      if (!current?.some(p => p.id === action.paperId)) return state
      if (action.type==='CONDITION_RESULT' && (state.session.projectId!==action.projectId || state.session.startedAt!==action.startedAt)) return state
      const papers = current.map(p => {
        if (p.id!==action.paperId) return p
        if (action.type==='ADD_EXPERIMENT_ROWS') return {...p,experimentRows:[...(p.experimentRows || []),...action.rows]}
        if (action.type==='UPDATE_EXPERIMENT_ROW') {
          return {...p, experimentRows:(p.experimentRows || []).map(row =>
            row.id===action.rowId ? {...row, ...action.changes} : row)}
        }
        const previous=p.conditionLookups?.[action.key]
        const visited=new Map((previous?.sources || []).map(s=>[s.url,s]))
        for (const source of action.result.sources || []) visited.set(source.url,source)
        const record={...action.result,sources:[...visited.values()]}
        return {...p,conditionLookups:{...p.conditionLookups,[action.key]:record}}
      })
      const projects = state.projects.map(p => p.id === state.session.projectId ? {...p, sessionPapers:papers} : p)
      return {...state, projects, session:{...state.session,papers}}
    }
    case 'TOGGLE_COMPARE': {
      const { paperId } = action
      const cur = state.compareIds || []
      const compareIds = cur.includes(paperId) ? cur.filter((id) => id !== paperId) : cur.length >= 3 ? cur : [...cur, paperId]
      return { ...state, compareIds }
    }
    case 'UPDATE_EVIDENCE': {
      const { paperId, evidence } = action
      if (!state.session.active) return state
      const papers = papersOf(state)
      const target = papers.find((p) => p.id === paperId)
      if (!target) return state
      const updated = applyEvidence(target, evidence)
      const nextPapers = papers.map((p) => (p.id === paperId ? updated : p))
      const featureSnapshot = { ...state.session.featureSnapshot, [paperId]: computeFeatures(updated, state.profile) }
      const sessionPapers = state.session.papers ? nextPapers : null // 本地演示库为共享数据，不就地修改
      const projects = state.session.projectId && sessionPapers
        ? state.projects.map((p) => (p.id === state.session.projectId ? { ...p, sessionPapers, featureSnapshot } : p))
        : state.projects
      return { ...state, session: { ...state.session, papers: sessionPapers, featureSnapshot }, projects }
    }
    case 'SAVE_REPLICATION': {
      if (!state.session.active) return state
      const { paperId, fields } = action
      const previous = state.replications[paperId]
      const paper = papersOf(state).find((item) => item.id === paperId)
      if (!previous && !paper) return state
      const record = {
        ...previous,
        paperId,
        title: previous?.title || paper.title,
        paperUrl: previous?.paperUrl ?? paper?.paperUrl ?? null,
        sources: previous?.sources ?? [
          { label: '官方仓库', url: paper.officialCode?.url },
          { label: '运行说明', url: paper.runInstructions?.url || paper.reproEntry?.url },
        ].filter((source) => source.url),
        evidence: previous?.evidence ?? (paper.runInstructions?.summary || paper.reproEntry?.note || ''),
        ...fields,
        updatedAt: Date.now(),
      }
      record.runs = updateRuns(previous,record,action.newRun)
      const replications = { ...state.replications, [paperId]: record }
      const projects = state.session.projectId
        ? state.projects.map((project) => project.id === state.session.projectId ? { ...project, replications } : project)
        : state.projects
      return { ...state, replications, projects }
    }
    case 'RESTORE_PROJECT':
      return {...state,projects:[action.project,...state.projects]}
    case 'COLLECT_PAPERS': {
      const project = state.projects.find(item => item.id === action.projectId)
      if (!project || (!action.paper && (project.id === state.session.projectId || !state.session.active))) return state
      const existing = project.sessionPapers ?? ALL_PAPERS
      const keys = new Set(existing.flatMap(collectionKeys))
      const selected = new Set(action.paper ? [action.paper.id] : action.ids)
      const additions = []
      const query = action.query ?? state.session.searchQuery
      const collectedFrom = query ? {
        query, yearFrom: action.paper ? null : state.session.yearFrom ?? null,
        queries: action.paper ? [query] : (state.session.searchQueries || []).filter(item => item.ok).map(item => item.query),
      } : undefined
      for (const paper of action.paper ? [action.paper] : papersOf(state)) {
        if (!selected.has(paper.id)) continue
        const aliases = collectionKeys(paper)
        if (aliases.some(key => keys.has(key))) continue
        aliases.forEach(key => keys.add(key))
        additions.push({...paper, collectedFrom})
      }
      const projects = additions.length ? state.projects.map(item => item.id === project.id ? {
        ...item,
        sessionPapers: [...existing, ...additions],
        source: item.source === 'local' && (action.paper || state.session.source !== 'local') ? 'mixed' : item.source,
        featureSnapshot: {...(item.featureSnapshot || snapshotFeatures(item.profile, existing)),
          ...snapshotFeatures(item.profile, additions)},
      } : item) : state.projects
      const updated = projects.find(item => item.id === project.id)
      const current = project.id === state.session.projectId && additions.length ? {
        papers: updated.sessionPapers, source: updated.source, featureSnapshot: updated.featureSnapshot,
        candidateIds: updated.sessionPapers.map(paper => paper.id),
      } : {}
      return {...state, projects, session: {...state.session, ...current, originProjectId:project.id,
        collectionResult:{projectId:project.id, added:additions.length, duplicates:selected.size-additions.length, lookupId:action.paper?.id}}}
    }
    case 'SAVE_PROJECT': {
      if (!state.session.active) return state
      const name = (action.name || '').trim() || `课题 ${new Date().toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
      const project = {
        id: 'proj_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name,
        savedAt: Date.now(),
        profile: { ...state.profile },
        task: { ...state.task },
        sessionPapers: state.session.papers || null, // null = 本地演示库
        source: state.session.source || 'local',
        searchQuery: state.session.searchQuery || null,
        searchQueries: state.session.searchQueries ?? null,
        searchPartial: !!state.session.searchPartial,
        yearFrom: state.session.yearFrom || null,
        featureSnapshot: state.session.featureSnapshot || {},
        feedbackEvents: [...state.feedbackEvents],
        notes: { ...state.notes },
        replications: { ...state.replications },
        lastSelectedId: state.session.selectedId || null,
        exportSelection: state.session.exportSelection ?? null,
      }
      return { ...state, projects: [project, ...state.projects] }
    }
    case 'SET_EXPORT_SELECTION': {
      const exportSelection = validExportSelection(action.ids, papersOf(state))
      const projects = state.session.projectId
        ? state.projects.map(project => project.id === state.session.projectId ? { ...project, exportSelection } : project)
        : state.projects
      return { ...state, session: { ...state.session, exportSelection }, projects }
    }
    case 'SELECT_PAPER': {
      const { paperId } = action
      if (!state.session.active) return state
      // 课题记住最后打开的论文：重开课题时恢复右栏详情
      const projects = state.session.projectId
        ? state.projects.map((p) => (p.id === state.session.projectId ? { ...p, lastSelectedId: paperId } : p))
        : state.projects
      return { ...state, session: { ...state.session, selectedId: paperId }, projects }
    }
    case 'OPEN_PROJECT': {
      const project = state.projects.find((p) => p.id === action.id)
      if (!project) return state
      const sessionPapers = project.sessionPapers || null
      const all = sessionPapers || ALL_PAPERS
      return {
        ...state,
        view: 'results',
        parsing: false,
        profile: { ...project.profile },
        task: { ...project.task },
        feedbackEvents: [...project.feedbackEvents],
        notes: { ...project.notes },
        replications: { ...project.replications },
        session: {
          active: true,
          projectId: project.id, // 打开课题：后续收藏/笔记自动保存回该课题
          papers: sessionPapers,
          source: project.source,
          searchQuery: project.searchQuery,
          searchQueries: project.searchQueries ?? null,
          searchPartial: !!project.searchPartial,
          yearFrom: project.yearFrom,
          searchError: null,
          candidateIds: all.map((p) => p.id),
          featureSnapshot: project.featureSnapshot && Object.keys(project.featureSnapshot).length ? project.featureSnapshot : snapshotFeatures(project.profile, all),
          prevRanking: null,
          lastStrategy: project.task.goalType,
          parseNotes: [`从课题「${project.name}」恢复（保存于 ${new Date(project.savedAt).toLocaleString('zh-CN')}）`],
          parseSource: 'rules',
          parseSourceReason: 'project_restore',
          feedbackNotes: [],
          feedbackSource: null,
          selectedId: project.lastSelectedId || null, // 恢复上次打开的论文（仍在列表中时由视图选用）
          exportSelection: validExportSelection(project.exportSelection, all),
          lastRound: { round: 1, strategyKey: project.task.goalType, ts: project.savedAt },
        },
      }
    }
    case 'DELETE_PROJECT': {
      return { ...state, projects: state.projects.filter((p) => p.id !== action.id) }
    }
    case 'RESET': {
      // 重置示例与画像，但保留用户保存的课题（个人资产）
      return { ...initialState, projects: state.projects }
    }
    case 'GO_HOME': {
      return { ...state, view: 'home' }
    }
    default:
      return state
  }
}

function loadInitialState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const saved = JSON.parse(raw)
      if (saved && saved.profile) {
        const restored = { ...initialState, ...saved, notes: saved.notes || {}, projects: saved.projects || [] }
        // 打开网站默认回首页：不恢复上次检索会话（已保存课题仍可从课题库找回）
        restored.view = 'home'
        if (restored.session) restored.session = { ...restored.session, active: false }
        return restored
      }
    }
  } catch (e) {
    /* 忽略损坏的本地状态 */
  }
  return initialState
}

const AppStateContext = createContext(null)

export function AppStateProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, loadInitialState)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch (e) {
      /* 存储失败不阻断体验 */
    }
  }, [state])

  const derived = useMemo(() => {
    if (!state.session.active) return null
    const ranked = computeRanking(state)
    const eligibleCount = ranked.length
    const byId = Object.fromEntries(ranked.map((r) => [r.paper.id, r]))
    const prevRanking = state.session.prevRanking
      ? { ...state.session.prevRanking, currentFullRanks: Object.fromEntries(ranked.map((r) => [r.paper.id, r.rank])) }
      : null
    return { ranked, eligibleCount, byId, prevRanking }
  }, [state])

  const latest = useRef(state)
  latest.current = state
  const value = useMemo(() => ({
    state, dispatch, derived,
    restoreProject(snapshot, reusableId) {
      const current=latest.current
      const existing=reusableId && current.projects.find(p=>p.id===reusableId)
      if(existing) return existing
      const id=reusableId || 'proj_'+(globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2))
      const project=restoredProject(snapshot,current.projects,id)
      const action={type:'RESTORE_PROJECT',project}
      const next=reducer(current,action)
      try { localStorage.setItem(STORAGE_KEY,JSON.stringify(next)) }
      catch { throw Error('浏览器未能保存备份，请检查可用空间和本地存储权限。') }
      latest.current=next
      dispatch(action)
      return project
    },
  }), [state, derived])
  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppStateContext)
  if (!ctx) throw new Error('useApp 必须在 AppStateProvider 内使用')
  return ctx
}

// 便捷 action creators
// 注意：首次解析与本轮反馈解析已升级为异步大模型调用（见 llmParse.js），
// 由视图层 await 后 dispatch START_SESSION / APPLY_FEEDBACK_PARSE。
export const actions = {
  setParsing: (value) => ({ type: 'SET_PARSING', value }),
  switchStrategy: (to) => ({ type: 'SWITCH_STRATEGY', to }),
  feedback: (paperId, feedbackType, reason = null) => ({ type: 'FEEDBACK', paperId, feedbackType, reason }),
  undo: () => ({ type: 'UNDO' }),
  reset: () => ({ type: 'RESET' }),
  goHome: () => ({ type: 'GO_HOME' }),
  updateProfile: (patch) => ({ type: 'UPDATE_PROFILE', patch }),
  updateNote: (paperId, text) => ({ type: 'UPDATE_NOTE', paperId, text }),
  saveReplication: (paperId, fields, newRun=false) => ({ type: 'SAVE_REPLICATION', paperId, fields, newRun }),
  updateEvidence: (paperId, evidence) => ({ type: 'UPDATE_EVIDENCE', paperId, evidence }),
  selectPaper: (paperId) => ({ type: 'SELECT_PAPER', paperId }),
  applyAutoEvidence: (paperId, evidence) => ({ type: 'APPLY_AUTO_EVIDENCE', paperId, evidence }),
  toggleCompare: (paperId) => ({ type: 'TOGGLE_COMPARE', paperId }),
  saveProject: (name) => ({ type: 'SAVE_PROJECT', name }),
  openProject: (id) => ({ type: 'OPEN_PROJECT', id }),
  deleteProject: (id) => ({ type: 'DELETE_PROJECT', id }),
}
