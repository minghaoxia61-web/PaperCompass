// PaperCompass 三 Agent 流水线（第一阶段：规则实现，接口与第二阶段的大模型调用保持一致）
// Agent 1 需求与反馈解析 → Agent 2 论文匹配 → Agent 3 推荐解释
// 召回、过滤、排序、反馈写入仍由 scoring.js 的程序逻辑负责。

import { STRATEGIES, FEATURE_LABELS, topicMatch, difficultyMatch, computeFeatures, reproEntryFeature } from './scoring.js'
import {buildSearchPlan} from './searchPlan.js'
import papersData from '../data/papers.json' with { type: 'json' }

export const ALL_PAPERS = papersData.papers
export const TOPIC_TAGS = papersData.topicTags

const TOPIC_KEYWORDS = [
  { tag: 'Agentic Recommender Systems', keys: ['agentic', 'agent', '推荐 agent', '智能体推荐', '交互式推荐'], en: 'agentic recommender system' },
  { tag: '多智能体推荐系统', keys: ['多智能体', 'multi-agent', 'multiagent', '协作推荐'], en: 'multi-agent recommendation system' },
  { tag: 'Memory in Recommendation Agents', keys: ['memory', '记忆'], en: 'memory recommendation agent' },
  { tag: 'Skill-Evolving Recommendation Agents', keys: ['skill', '技能'], en: 'skill recommendation agent' },
  { tag: 'LLM-based Recommendation', keys: ['llm', '大语言模型', '大模型', '语言模型'], en: 'large language model recommendation' },
  { tag: '推荐系统基础方法', keys: ['协同过滤', '排序学习', '召回', '矩阵分解', '推荐系统'], en: 'recommender system' },
  { tag: '用户建模与个性化推荐', keys: ['用户建模', '个性化', '用户画像'], en: 'user modeling personalized recommendation' },
  { tag: '论文复现与可解释推荐', keys: ['复现', '可解释', '推荐解释'], en: 'reproducible explainable recommendation' },
]

// 英文检索词映射（联网召回用）：方向标签 → 英文检索词，server 端也复用此表
export const TAG_EN_QUERY = Object.fromEntries(TOPIC_KEYWORDS.map((m) => [m.tag, m.en]))

// 规则版检索词构建：优先用文本命中方向的英文映射，其次用手动选择的兴趣标签，最后回退原文
export function buildSearchQuery({ text, matchedTags = [], interestTags = [] }) {
  const fromMatched = matchedTags.map((t) => TAG_EN_QUERY[t]).filter(Boolean)
  if (fromMatched.length) return fromMatched.slice(0, 2).join(' ')
  const fromInterests = (interestTags || []).map((t) => TAG_EN_QUERY[t] || (/^[a-zA-Z]/.test(t) ? t.toLowerCase() : null)).filter(Boolean)
  if (fromInterests.length) return fromInterests.slice(0, 2).join(' ')
  const t = (text || '').trim()
  // 文本以英文为主时可直接作检索词
  if (t && /^[a-zA-Z0-9 +\-]+$/.test(t) && t.length >= 4) return t.slice(0, 120)
  return null
}

// 年份下限提取：「2024 年以后 / 之后 / 以来 / 最近」等表达
export function extractYearFrom(text) {
  const t = normalize(text)
  const years = [...t.matchAll(/(19|20)\d{2}/g)].map((m) => Number(m[0]))
  if (!years.length) return null
  if (/以后|之后|以来|以来|最新|近年|新出|从\s*\d{4}\s*年/.test(t)) return Math.min(...years)
  if (/最近|近\s*\d+\s*年/.test(t) && years.length) return Math.min(...years)
  return null
}

function normalize(s) {
  return (s || '').toLowerCase()
}

function normalizeTitle(s) {
  return (s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim()
}

// 数据集名提取：公开数据集白名单匹配（大小写不敏感，保留原文写法；检索词变更时也用它同步 task.dataset）
export function extractDataset(text) {
  const KNOWN_DATASETS = ['MIND-small', 'MIND-large', 'MIND', 'MovieLens-1M', 'MovieLens', 'Amazon-Book', 'Alibaba-iFashion', 'Douban-Book', 'Yelp2018', 'Criteo', 'Last.FM', 'RetailRocket', 'Gowalla', 'ML-1M', 'YOOCHOOSE', 'DIGINETICA']
  const t = normalize(text)
  return KNOWN_DATASETS.find((d) => new RegExp('(?<![\\w-])'+d.toLowerCase().replace(/\./g,'\\.')+'(?![\\w-])').test(t)) || null
}

// ---------- Agent 1：需求与反馈解析 ----------

// 首次输入解析：画像 + 当前任务
export function runParsingAgent({ text, options = {}, currentProfile = null }) {
  const t = normalize(text)
  const evidence = { interestsFromText: [], techFromText: null, introFromText: null, goalFromText: null, hardFromText: null, softFromText: null }

  // 主题兴趣：优先文本识别，其次手动选项
  let interests = TOPIC_KEYWORDS.filter((m) => m.keys.some((k) => t.includes(k))).map((m) => m.tag)
  interests = [...new Set([...interests, ...(options.interests || [])])]
  evidence.interestsFromText = TOPIC_KEYWORDS.filter((m) => m.keys.some((k) => t.includes(k))).map((m) => m.tag)

  // 技术水平
  let techLevel = options.techLevel || currentProfile?.techLevel || null
  if (/博士|资深|高级|熟练|丰富/.test(t)) { techLevel = 'advanced'; evidence.techFromText = 'advanced' }
  else if (/研究生|硕士|中级|有一定|熟悉深度学习/.test(t)) { techLevel = 'intermediate'; evidence.techFromText = 'intermediate' }
  else if (/本科|新手|刚入门|基础|刚进|初学|新生|实习生/.test(t)) { techLevel = 'beginner'; evidence.techFromText = 'beginner' }

  // 入门偏好
  let preferIntro = options.preferIntro ?? currentProfile?.preferIntro ?? false
  if (/入门|新手|循序渐进|基础薄弱|第一篇/.test(t)) { preferIntro = true; evidence.introFromText = true }

  // 目标类型（策略）
  let goalType = options.goalType || 'explore'
  if (/复现|baseline|跑通|跑一遍|实现|复刻|运行|动手/.test(t)) { goalType = 'reproduce'; evidence.goalFromText = 'reproduce' }
  else if (/了解|综述|兴趣|方向|入门|全景|哪些/.test(t)) { goalType = 'explore'; evidence.goalFromText = 'explore' }

  // 硬条件：只看有官方代码的
  let officialCodeOnly = options.officialCodeOnly || false
  if (/(只看|只推荐|必须|一定要|仅限).*(代码|仓库|开源)|(代码|仓库|开源).*(必须|一定要)/.test(t)) {
    officialCodeOnly = true
    evidence.hardFromText = 'officialCodeOnly'
  }

  // 软偏好：优先有代码
  let preferCode = options.preferCode || false
  if (/(优先|最好|尽量|最好有).*(代码|仓库|开源)|代码.*(优先|最好)/.test(t)) {
    preferCode = true
    evidence.softFromText = 'preferCode'
  }
  if (/(优先|最好|尽量).*(运行说明|跑起来|readme)/.test(t)) preferCode = true

  // 已读论文：匹配《》书名号或已收录标题
  const readPaperIds = []
  const unmatchedTitles = []
  const quoted = [...text.matchAll(/[《【"]([^》】"]+)[》】"]/g)].map((m) => m[1])
  for (const q of quoted) {
    const hit = ALL_PAPERS.find((p) => normalizeTitle(p.title).includes(normalizeTitle(q)) || normalizeTitle(q).includes(normalizeTitle(p.title).slice(0, 20)))
    if (hit) readPaperIds.push(hit.id)
    else unmatchedTitles.push(q)
  }
  for (const p of ALL_PAPERS) {
    // 无书名号时：明确出现完整论文短名（≥8 个字符的标题片段）
    const short = normalizeTitle(p.title)
    if (short.length >= 10 && short.split(' ').length > 3 && normalizeTitle(text).includes(short)) {
      if (!readPaperIds.includes(p.id)) readPaperIds.push(p.id)
    }
  }

  // 联网召回：检索词与年份下限
  const matchedTags = TOPIC_KEYWORDS.filter((m) => m.keys.some((k) => t.includes(k))).map((m) => m.tag)
  const dataset = extractDataset(text)
  const builtQuery = buildSearchQuery({ text, matchedTags, interestTags: interests })
  const {primary:searchQuery, secondary:supplementalQuery} = buildSearchPlan({text,primary:builtQuery,dataset})
  const yearFrom = extractYearFrom(text)

  const profile = {
    interests: interests.length ? interests : currentProfile?.interests || [],
    techLevel: techLevel || 'beginner',
    preferIntro,
    weeklyHours: options.weeklyHours || currentProfile?.weeklyHours || 5,
    readIds: [...new Set([...(currentProfile?.readIds || []), ...readPaperIds])],
    favoriteIds: currentProfile?.favoriteIds || [],
  }

  const task = { goalType, text, officialCodeOnly, preferCode, searchQuery, supplementalQuery, dataset, yearFrom }

  const notes = [
    interests.length ? `识别研究兴趣：${interests.join('、')}` : '未从文本识别出研究兴趣，使用手动选项或默认',
    `技术水平：${{ beginner: '初学', intermediate: '中级', advanced: '高级' }[profile.techLevel]}${preferIntro ? '（希望推荐入门论文）' : ''}`,
    `当前目标：${STRATEGIES[goalType].name}${officialCodeOnly ? '｜硬条件：只看有官方代码的论文' : ''}${preferCode ? '｜软偏好：优先有代码' : ''}`,
    searchQuery ? `联网检索词：${searchQuery}${supplementalQuery ? ` ＋ 补充查询「${supplementalQuery}」` : ''}${yearFrom ? `（年份 ≥ ${yearFrom}）` : ''}` : '未生成联网检索词，将使用内置演示论文库',
    dataset ? `识别目标数据集：${dataset}（证据将按数据集绑定核对）` : null,
    readPaperIds.length ? `识别已读论文 ${readPaperIds.length} 篇（将按 ID 过滤）` : null,
    unmatchedTitles.length ? `以下书名未匹配到内置论文库，保留原文待确认：${unmatchedTitles.join('、')}` : null,
  ].filter(Boolean)

  return {
    agent: '需求与反馈解析 Agent',
    output: { profile, task, readPaperIds, unmatchedTitles, evidence },
    notes,
  }
}

// 第二轮反馈解析：只更新当前任务与偏好，不改动候选库和特征快照
export function runFeedbackParsingAgent({ text, currentTask }) {
  const t = normalize(text)
  const updates = {}
  const notes = []

  let goalType = currentTask.goalType
  if (/复现|baseline|跑通|跑一遍|实现|复刻|运行|动手/.test(t)) goalType = 'reproduce'
  else if (/了解|综述|兴趣|方向|入门|全景/.test(t)) goalType = 'explore'
  if (goalType !== currentTask.goalType) { updates.goalType = goalType; notes.push(`目标切换为「${STRATEGIES[goalType].name}」`) }

  let officialCodeOnly = currentTask.officialCodeOnly
  if (/(只看|只推荐|必须|一定要|仅限).*(代码|仓库|开源)/.test(t)) { officialCodeOnly = true; notes.push('启用硬过滤：只看有官方代码的论文') }
  updates.officialCodeOnly = officialCodeOnly

  let preferCode = currentTask.preferCode
  if (/(优先|最好|尽量).*(代码|仓库|开源|运行说明|readme)/.test(t)) { preferCode = true; notes.push('软偏好：优先有官方代码与运行说明') }
  updates.preferCode = preferCode

  // 主题/年份范围变化：需要重新联网搜索（新检索词或新年份）
  const newYearFrom = extractYearFrom(text)
  const newMatchedTags = TOPIC_KEYWORDS.filter((m) => m.keys.some((k) => t.includes(k))).map((m) => m.tag)
  const newQuery = buildSearchQuery({ text, matchedTags: newMatchedTags, interestTags: [] })
  const topicChanged = (newQuery && newQuery !== currentTask.searchQuery) || (newYearFrom && newYearFrom !== currentTask.yearFrom)
  let scope = 'goal'
  if (topicChanged && newQuery) {
    scope = 'topic'
    updates.searchQuery = newQuery
    if (newYearFrom) updates.yearFrom = newYearFrom
    notes.push(`研究主题或年份范围变化，将用新检索词「${newQuery}」重新联网检索`)
  }

  if (notes.length === 0) notes.push('本轮反馈未改变策略，仅记录为阅读偏好')

  return {
    agent: '需求与反馈解析 Agent',
    output: { task: { ...currentTask, ...updates, text }, scope },
    notes,
  }
}

// ---------- Agent 2：论文匹配 ----------

export function runMatchingAgent({ eligiblePapers, featureMap, profile, readPapers }) {
  const readTags = [...new Set(readPapers.flatMap((p) => p.topics))]
  const results = eligiblePapers.map((p) => {
    const tm = topicMatch(p, profile.interests)
    const dm = difficultyMatch(p, profile)
    const readRelated = readPapers.filter((rp) => rp.topics.some((tg) => p.topics.includes(tg)))
    return {
      paperId: p.id,
      title: p.title,
      topicMatched: tm.matched,
      topicScore: tm.score,
      difficultyLabel: dm.label,
      prerequisites: p.prerequisites,
      relationToRead: readRelated.length
        ? `与已读《${readRelated[0].title}》同属${p.topics.filter((tg) => readTags.includes(tg)).join('/')}方向，可对照阅读`
        : null,
    }
  })
  return {
    agent: '论文匹配 Agent',
    output: { matches: results },
    notes: [
      `对 ${results.length} 篇候选完成主题/先修/已读关系匹配`,
      `${results.filter((r) => r.topicScore > 0).length} 篇与当前兴趣有直接主题交集`,
    ],
  }
}

// ---------- Agent 3：推荐解释 ----------

const LEVEL_LABEL = { beginner: '初学', intermediate: '中级', advanced: '高级' }

function fmt(x) {
  return (x * 100).toFixed(1)
}

export function runExplanationAgent({ first, alternates, prevRanking, currentStrategy, profile, task, eligibleCount, firstGate = null, currentFullRanks = null, papers = ALL_PAPERS }) {
  const strategy = STRATEGIES[currentStrategy]
  const explanations = []

  function cardReason(item, role) {
    const f = item.features
    const m = f.meta
    const re = reproEntryFeature(item.paper)
    const parts = []
    if (m.topicMatched.length) parts.push(`与你的兴趣「${m.topicMatched.join('、')}」匹配`)
    parts.push(`难度${m.difficulty.label}，适合${LEVEL_LABEL[profile.techLevel]}基础${profile.preferIntro ? '（已按入门偏好调整）' : ''}`)
    if (m.code.score === 1) parts.push('官方代码已核验（可打开仓库）')
    else if (m.code.status === '待核验') parts.push('代码状态待核验，暂不计分')
    else parts.push('暂未找到官方代码')
    if (m.run.score === 1) parts.push('有已核验的运行说明')
    const swap = prevRanking && prevRanking.ranks[item.paper.id] !== undefined && prevRanking.ranks[item.paper.id] !== item.rank
      ? `（${prevRanking.strategyName}下第 ${prevRanking.ranks[item.paper.id]} 名 → 现第 ${item.rank} 名）`
      : ''
    // 「为什么现在读」由实际排名与首推资格决定，不再笼统说"综合得分最高"
    const gatedHere = firstGate ? firstGate(item) : true
    let topClaim
    if (item.rank === 1) {
      topClaim = '它是满足当前任务条件的候选中综合匹配分最高者（第 1 名）'
    } else if (role === '首推' && firstGate && gatedHere) {
      topClaim = `复现任务要求「提供推荐实验运行入口」，它是满足该条件且核验通过的候选中综合匹配分最高者（全库第 ${item.rank} 名，得分更高的候选未提供可运行的推荐实验入口）`
    } else {
      topClaim = `综合匹配分位列全库第 ${item.rank} 名`
    }
    // 联网结果没有人工整理的建议章节/下一步，按目标类型给可执行降级文案
    const sectionTip = item.paper.suggestedSection
      ? `建议先读${item.paper.suggestedSection}`
      : '建议先读摘要与实验设置部分'
    const nextStepTip =
      item.paper.suggestedNextStep ||
      (task?.goalType === 'reproduce' && re.score !== 1
        ? '打开原文确认官方代码与推荐实验入口，核验通过后即可应用复现首推规则'
        : task?.goalType === 'reproduce'
          ? '按论文实验部分逐步跑通推荐实验'
          : '从摘要与引言读起，确认与你的方向的匹配度')
    return {
      role,
      paperId: item.paper.id,
      reason: parts.join('；') + (swap ? '。' + swap : ''),
      whyNow: `为什么现在读：${topClaim}；${sectionTip}；${nextStepTip}。`,
      evidence: {
        topic: m.topicMatched,
        codeStatus: m.code.status,
        codeUrl: m.code.url,
        runStatus: m.run.status,
        runUrl: m.run.url,
        paperUrl: item.paper.paperUrl,
        reproEntry: { status: re.status, note: re.note },
      },
    }
  }

  if (first) explanations.push(cardReason(first, '首推'))
  alternates.forEach((a, i) => explanations.push(cardReason(a, `备选${i + 1}`)))

  // 换位说明：对比前后名次，自动归因到分项贡献变化
  const swapExplanations = []
  if (prevRanking) {
    // 首推更换说明：首推资格（如复现任务的推荐实验入口）或候选变化导致首推换人时，最先解释
    if (prevRanking.firstId && first && prevRanking.firstId !== first.paper.id) {
      const oldP = ALL_PAPERS.find((p) => p.id === prevRanking.firstId)
      if (oldP) {
        const oldRe = reproEntryFeature(oldP)
        const newRe = reproEntryFeature(first.paper)
        const gateNow = Boolean(firstGate)
        const text = gateNow && oldRe.score < 1 && newRe.score === 1
          ? `首推从《${oldP.title}》换为《${first.paper.title}》：复现任务要求「提供推荐实验运行入口」这一可核验条件。《${oldP.title}》的官方仓库与运行说明虽已核验，但${oldRe.note}，不满足首推资格；《${first.paper.title}》${newRe.note}，且在满足条件的候选中综合匹配分最高。`
          : `首推从《${oldP.title}》换为《${first.paper.title}》：候选集合或资格条件变化后，它是当前条件下综合匹配分最高的候选。`
        swapExplanations.push({
          kind: 'first-swap',
          paperId: first.paper.id,
          title: first.paper.title,
          from: prevRanking.fullRanks?.[first.paper.id] ?? prevRanking.ranks?.[first.paper.id] ?? null,
          to: first.rank,
          direction: 'up',
          text,
        })
      }
    }
    for (const item of [...(first ? [first] : []), ...alternates]) {
      const before = prevRanking.ranks[item.paper.id]
      if (before === undefined || before === item.rank) continue
      const prevWeights = STRATEGIES[prevRanking.strategyKey].weights
      const curWeights = STRATEGIES[currentStrategy].weights
      const deltas = Object.keys(curWeights)
        .map((k) => ({ k, from: prevWeights[k] * item.features[k], to: curWeights[k] * item.features[k] }))
        .filter((d) => Math.abs(d.to - d.from) > 1e-9)
        .map((d) => `${FEATURE_LABELS[d.k]}（权重 ${(prevWeights[d.k] * 100).toFixed(0)}%→${(curWeights[d.k] * 100).toFixed(0)}%，贡献 ${fmt(d.from)}→${fmt(d.to)}）`)
      swapExplanations.push({
        paperId: item.paper.id,
        title: item.paper.title,
        from: before,
        to: item.rank,
        direction: item.rank < before ? 'up' : 'down',
        text: `《${item.paper.title}》从${prevRanking.strategyName}下第 ${before} 名变为第 ${item.rank} 名。归因：${deltas.join('；') || '候选集合变化'}。`,
      })
    }
    // 未进首屏但名次发生变化的论文（联网候选也覆盖：papers 为当前会话候选集）
    if (prevRanking.fullRanks && currentFullRanks) {
      for (const [id, before] of Object.entries(prevRanking.fullRanks)) {
        const cur = currentFullRanks[id]
        if (cur === undefined || Math.abs(cur - before) < 1 || [...(first ? [first] : []), ...alternates].some((it) => it.paper.id === id)) continue
        const p = papers.find((pp) => pp.id === id)
        if (!p) continue
        const codeOk = p.officialCode?.status === '已核验'
        swapExplanations.push({
          paperId: id,
          title: p.title,
          from: before,
          to: cur,
          direction: cur < before ? 'up' : 'down',
          text: `《${p.title}》从第 ${before} 名变为第 ${cur} 名${cur < before ? '（其官方代码与运行说明已核验，复现策略下获得更高权重）' : codeOk ? '' : '（代码证据未核验，复现策略下不加分）'}。`,
        })
      }
    }
  }

  const readingOrder = first
    ? [
        `第 1 步：先读《${first.paper.title}》的${first.paper.suggestedSection}`,
        alternates[0] ? `第 2 步：需要对照不同方法时读《${alternates[0].paper.title}》` : null,
        alternates[1] ? `第 3 步：进一步扩展读《${alternates[1].paper.title}》` : null,
      ].filter(Boolean)
    : []

  return {
    agent: '推荐解释 Agent',
    output: { explanations, swapExplanations, readingOrder, strategy: strategy.name },
    notes: [
      `当前策略「${strategy.name}」：${strategy.description}`,
      first
        ? `首推综合匹配分 ${fmt(first.score)}，候选池共 ${eligibleCount} 篇${firstGate && reproEntryFeature(first.paper).score === 1 ? '（满足复现任务「推荐实验运行入口」资格）' : firstGate ? '（无已核验推荐实验入口的候选，按综合匹配分回退）' : ''}`
        : '无首推（候选为空）',
      swapExplanations.length ? `检测到 ${swapExplanations.length} 处变化（含首推更换），已生成归因` : '本轮无名次变化',
    ],
  }
}

// ---------- 流水线编排 ----------

export function runPipeline({ text, options = {}, currentProfile = null, currentTask = null, isFeedbackRound = false }) {
  const parse = isFeedbackRound
    ? runFeedbackParsingAgent({ text, currentTask })
    : runParsingAgent({ text, options, currentProfile })
  return { parse }
}
