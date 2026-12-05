// PaperCompass 确定性评分与排序模块（纯函数，不依赖 React）
// 排序、权重、去重、过滤全部由程序负责，大模型只做解析与解释。

export const STRATEGIES = {
  explore: {
    key: 'explore',
    name: '探索方向',
    description: '优先建立方向全景与兴趣匹配',
    weights: { topic: 0.45, difficulty: 0.25, code: 0.1, run: 0.1, recency: 0.1 },
  },
  reproduce: {
    key: 'reproduce',
    name: '本周复现',
    description: '优先官方代码、运行说明，尽快跑通 baseline',
    weights: { topic: 0.35, difficulty: 0.2, code: 0.2, run: 0.2, recency: 0.05 },
  },
}

export const FEATURE_LABELS = {
  topic: '主题匹配',
  difficulty: '难度匹配',
  code: '官方代码',
  run: '运行说明',
  recency: '时效性',
}

// ---------- 特征计算（0–1，全部可解释） ----------

export function difficultyNormalized(paper) {
  // difficulty 1–5 → 0–1
  return (paper.difficulty - 1) / 4
}

export function topicMatch(paper, interestTags) {
  const matched = paper.topics.filter((t) => interestTags.includes(t))
  const denom = Math.max(1, Math.min(interestTags.length, paper.topics.length))
  const score = matched.length === 0 ? 0 : Math.min(1, matched.length / denom)
  return { score, matched, unmatchedInterests: interestTags.filter((t) => !paper.topics.includes(t)) }
}

export function difficultyMatch(paper, profile) {
  const targetBase = { beginner: 0.2, intermediate: 0.5, advanced: 0.75 }[profile.techLevel] ?? 0.5
  const target = profile.preferIntro ? Math.max(0, targetBase - 0.1) : targetBase
  const norm = difficultyNormalized(paper)
  const score = Math.max(0, 1 - Math.abs(norm - target))
  return {
    score,
    paperDifficultyNorm: norm,
    target,
    label: norm <= 0.2 ? '入门' : norm <= 0.45 ? '较易' : norm <= 0.7 ? '中等' : '偏难',
  }
}

// 用户补充证据的有效状态：已核验（内置人工核验或用户贴链接）、已核对运行说明、已实跑
export const VERIFIED_STATUSES = ['已核验', '已核对运行说明', '已实跑']

export function codeFeature(paper) {
  // 未核验的证据不加分：「已核验/已实跑 + 有链接」才计 1 分
  const ok = paper.officialCode && VERIFIED_STATUSES.includes(paper.officialCode.status) && paper.officialCode.url
  return {
    score: ok ? 1 : 0,
    status: paper.officialCode ? paper.officialCode.status : '暂未找到',
    url: paper.officialCode ? paper.officialCode.url : null,
    note: paper.officialCode ? paper.officialCode.note : null,
  }
}

export function runFeature(paper) {
  const ri = paper.runInstructions || { status: '暂未找到' }
  const ok = VERIFIED_STATUSES.includes(ri.status)
  return {
    score: ok ? 1 : 0,
    status: ri.status,
    url: ri.url || null,
    summary: ri.summary,
  }
}

// 复现任务的首推资格特征：是否提供「推荐实验运行入口」（训练/评测命令 + 数据集）
// 与运行说明不同：启动一个模拟/部署不算，必须能跑推荐实验本身。未核验不计为满足。
export function reproEntryFeature(paper) {
  const re = paper.reproEntry || { status: '暂未找到' }
  const ok = VERIFIED_STATUSES.includes(re.status)
  return {
    score: ok ? 1 : 0,
    status: re.status,
    note: re.note,
    verifiedDate: re.verifiedDate || null,
  }
}

export function recencyFeature(paper, currentYear = 2026) {
  const score = Math.min(1, Math.max(0, (paper.year - 2015) / 10))
  const gap = currentYear - paper.year
  return { score, label: gap <= 2 ? '很新' : gap <= 5 ? '较新' : gap <= 8 ? '中等' : '经典' }
}

// 计算单篇论文特征快照（与当前策略无关，可在会话内复用）
export function computeFeatures(paper, profile) {
  // 内置库有主题标签；联网结果没有 → 用 Semantic Scholar 相关性排序作为主题分（可解释来源）
  const tm =
    paper.topics && paper.topics.length
      ? topicMatch(paper, profile.interests)
      : paper.relevanceScore != null
        ? { score: paper.relevanceScore, matched: [`检索词「${paper.searchQuery || '联网检索'}」`], unmatchedInterests: profile.interests }
        : topicMatch(paper, profile.interests)
  const dm = difficultyMatch(paper, profile)
  const cf = codeFeature(paper)
  const rf = runFeature(paper)
  const rc = recencyFeature(paper)
  return {
    paperId: paper.id,
    topic: tm.score,
    difficulty: dm.score,
    code: cf.score,
    run: rf.score,
    recency: rc.score,
    // 解释用元数据
    meta: { topicMatched: tm.matched, difficulty: dm, code: cf, run: rf, recency: rc },
  }
}

// ---------- 评分与排序 ----------

export function scorePaper(features, weights) {
  const contributions = {}
  let total = 0
  for (const k of Object.keys(weights)) {
    const c = weights[k] * features[k]
    contributions[k] = c
    total += c
  }
  return { total, contributions }
}

export function rankPapers(papers, featureMap, strategyKey) {
  const weights = STRATEGIES[strategyKey].weights
  const scored = papers.map((p) => {
    const f = featureMap[p.id]
    const { total, contributions } = scorePaper(f, weights)
    return { paper: p, features: f, contributions, score: total }
  })
  // 同分按稳定论文 ID 排序
  scored.sort((a, b) => b.score - a.score || a.paper.id.localeCompare(b.paper.id))
  return scored.map((s, i) => ({ ...s, rank: i + 1 }))
}

// ---------- 候选资格（先应用硬条件，再做排序） ----------

export function filterEligible(papers, { readIds = [], skippedIds = [], officialCodeOnly = false, featureMap = null }) {
  const readSet = new Set(readIds)
  const skipSet = new Set(skippedIds)
  return papers.filter((p) => {
    if (readSet.has(p.id)) return false
    if (skipSet.has(p.id)) return false
    if (officialCodeOnly) {
      const cf = featureMap ? featureMap[p.id]?.meta?.code : codeFeature(p)
      if (!cf || cf.score < 1) return false
    }
    return true
  })
}

// ---------- 召回过程摘要：候选库 → 硬条件过滤 → 排序（供解释面板展示"为什么没推荐它"） ----------

export function computeRecallSummary({ papers, readIds = [], skippedIds = [], officialCodeOnly = false, featureMap = null }) {
  const eligible = filterEligible(papers, { readIds, skippedIds, officialCodeOnly, featureMap })
  const filtered = []
  for (const p of papers) {
    if (readIds.includes(p.id)) {
      filtered.push({ id: p.id, title: p.title, reason: '已读（不再重复推荐）' })
      continue
    }
    if (skippedIds.includes(p.id)) {
      filtered.push({ id: p.id, title: p.title, reason: '本轮已跳过' })
      continue
    }
    if (officialCodeOnly) {
      const cf = featureMap ? featureMap[p.id]?.meta?.code : codeFeature(p)
      if (!cf || cf.score < 1) filtered.push({ id: p.id, title: p.title, reason: '硬过滤：官方代码未核验' })
    }
  }
  return {
    total: papers.length,
    eligibleCount: eligible.length,
    filtered, // 被硬条件过滤掉的论文及原因
  }
}

// ---------- 首推与备选选择 ----------
// firstGate（可选）：首推资格门槛函数（item => boolean），如复现任务要求「已核验的推荐实验运行入口」。
// 满足门槛的候选中综合匹配分最高者成为首推；无候选满足时回退为综合匹配分最高者。
// 备选始终为其余候选中综合匹配分最高的最多 2 篇。
export function pickFirstAndAlternates(ranked, maxAlternates = 2, firstGate = null) {
  if (ranked.length === 0) return { first: null, alternates: [], gateApplied: false, gateFallback: false }
  let first = ranked[0]
  let gateApplied = false
  if (firstGate) {
    gateApplied = true
    const qualified = ranked.find((r) => firstGate(r))
    if (qualified && qualified !== ranked[0]) {
      first = qualified
    }
  }
  const gateFallback = gateApplied && first === ranked[0] && !firstGate(ranked[0])
  const rest = ranked.filter((r) => r !== first)
  return { first, alternates: rest.slice(0, maxAlternates), gateApplied, gateFallback }
}
