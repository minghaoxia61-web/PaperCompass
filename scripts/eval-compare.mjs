// 评测：联网检索（原查询 + 补充查询，合并去重），比较三套排序
//   A = API 原始顺序（合并后前 3）
//   B = 文献台原排序（无自动证据，复现任务带首推资格门槛）
//   C = 文献台证据排序（对 B 前 8 篇查自动证据后重排）
// 补充查询：从用户输入提取方法名 + 数据集名（+指标），追加「baseline」；合并按 DOI / arXiv ID / 规范化标题去重
// 用法：node scripts/eval-compare.mjs T3 T4 T5   （或 node scripts/eval-compare.mjs 全部任务）
// 输出：eval/data/task-<id>.json（原始数据 + 三套前 3 + 去重标注清单 + 隐藏来源的映射表）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { computeFeatures, filterEligible, rankPapers, pickFirstAndAlternates, reproEntryFeature } from '../src/lib/scoring.js'
import { mergeAutoEvidence } from '../src/lib/evidence.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DATA_DIR = path.join(ROOT, 'eval', 'data')
fs.mkdirSync(DATA_DIR, { recursive: true })

const BASE = 'http://localhost:8787'
const EVIDENCE_SLEEP_MS = 8000 // GitHub 未认证搜索 10 次/分钟，每次 evidence/find 用 2 次配额
const SEARCH_SLEEP_MS = 30000 // 两次检索之间留间隔，避开 S2 限流

// ---------- 任务定义：通过条件事先写好，标注时逐条核对 ----------
export const TASKS = [
  {
    id: 'T1',
    kind: '复现',
    userQuery: '帮我找一篇能在公开数据集上训练的会话推荐 baseline。',
    searchQuery: 'session-based recommendation',
    supplementalQuery: 'session-based recommendation baseline',
    yearFrom: 2010,
    profile: { interests: [], techLevel: 'intermediate', preferIntro: false },
    passCriteria: [
      '论文属于会话推荐（session-based recommendation）',
      '有公开数据集（论文或仓库明确给出数据集名称与获取方式）',
      '仓库文档给出对应的训练命令',
    ],
  },
  {
    id: 'T2',
    kind: '复现',
    userQuery: '帮我找一篇在 Yelp2018 上评估的图推荐论文，我想对照 Recall@20。',
    searchQuery: 'graph collaborative filtering Yelp2018',
    supplementalQuery: 'graph collaborative filtering Yelp2018 Recall@20',
    yearFrom: 2019,
    profile: { interests: [], techLevel: 'intermediate', preferIntro: false },
    passCriteria: [
      '论文或实验文档明确写到 Yelp2018',
      '明确写到 Recall@20 指标',
      '有官方代码或作者维护的实现',
    ],
  },
  {
    id: 'T3',
    kind: '复现',
    userQuery: '我想复现一个经典的矩阵分解推荐 baseline，最好能在 MovieLens 上直接训练。',
    searchQuery: 'matrix factorization recommendation MovieLens',
    supplementalQuery: 'matrix factorization MovieLens baseline',
    yearFrom: 2005,
    profile: { interests: [], techLevel: 'intermediate', preferIntro: false },
    passCriteria: [
      '论文属于矩阵分解/经典协同过滤推荐',
      '明确用 MovieLens 公开数据集',
      '仓库文档给出对应的训练命令',
    ],
  },
  {
    id: 'T4',
    kind: '复现',
    userQuery: '帮我找一篇有官方 PyTorch 实现的新闻推荐论文，我想跑 MIND 数据集。',
    searchQuery: 'news recommendation MIND',
    supplementalQuery: 'neural news recommendation MIND baseline',
    yearFrom: 2019,
    profile: { interests: [], techLevel: 'intermediate', preferIntro: false },
    passCriteria: [
      '论文属于新闻推荐',
      '明确用 MIND 数据集',
      '有官方或作者维护的 PyTorch 实现，仓库文档给出训练命令',
    ],
  },
  {
    id: 'T5',
    kind: '复现',
    userQuery: '找一篇在 Amazon-Book 上评估的序列推荐论文，我想对照 NDCG@10。',
    searchQuery: 'sequential recommendation Amazon-book',
    supplementalQuery: 'sequential recommendation Amazon-book baseline',
    yearFrom: 2017,
    profile: { interests: [], techLevel: 'intermediate', preferIntro: false },
    passCriteria: [
      '论文属于序列推荐',
      '明确写到 Amazon-Book 数据集',
      '明确写到 NDCG@10 指标',
      '有官方或作者维护的实现',
    ],
  },
  {
    id: 'T6',
    kind: '入门',
    userQuery: '我刚开始学推荐系统，帮我找一篇讲协同过滤原理的入门论文。',
    searchQuery: 'collaborative filtering survey',
    yearFrom: null,
    profile: { interests: [], techLevel: 'beginner', preferIntro: true },
    passCriteria: [
      '主题是协同过滤/推荐系统基础',
      '综述、教程或奠基性论文（非增量改进）',
      '有可公开获取的 PDF',
    ],
  },
  {
    id: 'T7',
    kind: '入门',
    userQuery: '我要给团队做一次图神经网络的分享，帮我找图推荐的综述或经典论文。',
    searchQuery: 'graph neural network recommendation survey',
    yearFrom: 2019,
    profile: { interests: [], techLevel: 'intermediate', preferIntro: false },
    passCriteria: [
      '主题是图推荐/GNN 用于推荐',
      '综述或奠基论文（如 NGCF/LightGCN 一类）',
      '有可公开获取的 PDF',
    ],
  },
  {
    id: 'T8',
    kind: '边界',
    userQuery: '帮我找一篇用强化学习做推荐、在 RetailRocket 数据集上评估的论文，我想复现。',
    searchQuery: 'reinforcement learning recommendation RetailRocket',
    supplementalQuery: 'reinforcement learning recommendation RetailRocket baseline',
    yearFrom: 2017,
    profile: { interests: [], techLevel: 'intermediate', preferIntro: false },
    passCriteria: [
      '论文属于强化学习推荐',
      '明确用 RetailRocket 数据集',
      '有可运行的复现入口（训练/评测命令）',
    ],
  },
  // 验收题：未参与本轮检索调参，用于检验改动是否泛化
  {
    id: 'V1',
    kind: '复现',
    userQuery: '帮我找一篇 CTR 预测论文，有官方深度学习实现，我想在 Criteo 数据集上跑。',
    searchQuery: 'click-through rate prediction Criteo',
    supplementalQuery: 'click-through rate prediction Criteo baseline',
    yearFrom: 2016,
    profile: { interests: [], techLevel: 'intermediate', preferIntro: false },
    passCriteria: [
      '论文属于 CTR 预测（点击率预估）',
      '明确用 Criteo 公开数据集',
      '仓库文档给出对应的训练命令',
    ],
  },
  {
    id: 'V2',
    kind: '复现',
    userQuery: '帮我找一篇知识图谱增强的推荐论文，有官方实现，我想在 Last.FM 数据集上复现。',
    searchQuery: 'knowledge graph recommendation Last.FM',
    supplementalQuery: 'knowledge-aware recommendation Last.FM baseline',
    yearFrom: 2019,
    profile: { interests: [], techLevel: 'intermediate', preferIntro: false },
    passCriteria: [
      '论文属于知识图谱增强推荐',
      '明确用 Last.FM（KG 版）数据集',
      '有官方或作者维护的实现，仓库文档给出训练命令',
    ],
  },
]

async function post(pathName, body) {
  const res = await fetch(BASE + pathName, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return res.json()
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function normalizeTitle(s) {
  return (s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim()
}

// 跨查询去重键：S2 paperId / DOI / arXiv ID / 规范化标题
function paperKeys(p) {
  const ext = p.externalIds || {}
  return [
    p.id,
    ext.DOI ? `doi:${String(ext.DOI).toLowerCase()}` : null,
    ext.ArXiv ? `arxiv:${String(ext.ArXiv).toLowerCase()}` : null,
    normalizeTitle(p.title),
  ].filter(Boolean)
}

// 合并两次检索：按名次轮询交错（orig[0], sup[0], orig[1], sup[1]…），DOI / arXiv ID / 规范化标题去重；
// relevanceScore 按合并后名次重排（与 server mapS2Paper 同公式）
function mergeQueries(orig, sup) {
  const seen = new Set()
  const merged = []
  const maxLen = Math.max((orig || []).length, (sup || []).length)
  for (let i = 0; i < maxLen; i++) {
    for (const [p, from] of [[orig?.[i], 'orig'], [sup?.[i], 'sup']]) {
      if (!p) continue
      const keys = paperKeys(p)
      if (keys.some((k) => seen.has(k))) continue
      keys.forEach((k) => seen.add(k))
      merged.push({ ...p, from, origRank: from === 'orig' ? i + 1 : null, supRank: from === 'sup' ? i + 1 : null })
    }
  }
  return merged.map((p, i) => ({ ...p, relevanceScore: Math.max(0.55, 1 - i * 0.05) }))
}

// 复现/边界任务首推资格门槛（与 Results.jsx reproGate 一致）；入门任务无门槛
function reproGate(task) {
  return task.kind === '入门' ? null : (item) => reproEntryFeature(item.paper).score === 1
}

// 排序策略：入门=explore，复现/边界=reproduce（与产品 goalType 一致）
function strategyKey(task) {
  return task.kind === '入门' ? 'explore' : 'reproduce'
}

// 产品同款「前 3」：首推 + 2 备选（门槛影响首推位置，不影响备选）
function displayTop3(ranked, gate) {
  const { first, alternates } = pickFirstAndAlternates(ranked, 2, gate)
  return [first, ...alternates].filter(Boolean)
}

function brief(p) {
  return {
    id: p.id,
    title: p.title,
    year: p.year,
    venue: p.venue,
    paperUrl: p.paperUrl,
    citationCount: p.citationCount ?? null,
  }
}

async function runTask(task) {
  console.log(`\n========== ${task.id}（${task.kind}）==========`)
  console.log(`用户输入：${task.userQuery}`)
  console.log(`检索词：${task.searchQuery}（yearFrom=${task.yearFrom ?? '不限'}）`)

  // 1) 联网检索：原查询 + 补充查询（针对复现条件），合并去重
  const searchedAt = new Date().toISOString()
  const search = await post('/api/papers/search', { query: task.searchQuery, yearFrom: task.yearFrom })
  if (!search.ok || !(search.papers || []).length) {
    console.log(`  ✗ 原查询检索失败或无候选：${JSON.stringify(search).slice(0, 200)}`)
    return { task: task.id, error: 'search failed', detail: search, searchedAt }
  }
  const origPapers = search.papers
  console.log(`  原查询「${task.searchQuery}」候选 ${origPapers.length} 篇`)

  // 补充查询：方法名 + 数据集名 + baseline（从用户输入提取）
  await sleep(SEARCH_SLEEP_MS)
  let supPapers = []
  let supStatus = '未配置'
  if (task.supplementalQuery) {
    const sup = await post('/api/papers/search', { query: task.supplementalQuery, yearFrom: task.yearFrom })
    supStatus = sup.ok ? `候选 ${(sup.papers || []).length} 篇` : `失败：${sup.reason || 'unknown'}`
    console.log(`  补充查询「${task.supplementalQuery}」${supStatus}`)
    if (sup.ok) supPapers = sup.papers || []
  }

  const papers = mergeQueries(origPapers, supPapers)
  const supOnly = papers.filter((p) => p.from === 'sup').length
  console.log(`  合并后 ${papers.length} 篇（补充查询新增 ${supOnly} 篇），取前 10 存档`)
  const searchProvenance = Object.fromEntries(papers.map((p, i) => [p.id, { from: p.from, origRank: p.origRank ?? null, supRank: p.supRank ?? null, mergedRank: i + 1 }]))
  const apiTop10 = papers.slice(0, 10).map((p, i) => ({ apiRank: i + 1, from: p.from, ...brief(p) }))

  // 2) 排序 B：文献台原排序（无自动证据）
  const profile = { ...task.profile, readIds: [], favoriteIds: [] }
  const featuresB = Object.fromEntries(papers.map((p) => [p.id, computeFeatures(p, profile)]))
  const eligibleB = filterEligible(papers, { featureMap: featuresB })
  const rankedB = rankPapers(eligibleB, featuresB, strategyKey(task))
  const gate = reproGate(task)
  const top3B = displayTop3(rankedB, gate)
  const { gateFallback: fallbackB } = pickFirstAndAlternates(rankedB, 2, gate)
  console.log(`  排序 B 前 3：${top3B.map((r, i) => `${i + 1}.${r.paper.title.slice(0, 36)}`).join(' | ')}${fallbackB ? '（无满足门槛候选，回退）' : ''}`)

  // 3) 自动证据：对 B 排序前 8 篇（产品行为 findBatch(top8)，本轮由 5 扩到 8），节流防 GitHub 限流
  const top8 = rankedB.slice(0, 8).map((r) => r.paper)
  const evidenceByPaper = {}
  const merged = papers.map((p) => p)
  for (let i = 0; i < top8.length; i++) {
    const p = top8[i]
    if (i > 0) await sleep(EVIDENCE_SLEEP_MS)
    console.log(`  证据 ${i + 1}/8：${p.title.slice(0, 50)}`)
    const ev = await post('/api/evidence/find', {
      title: p.title, authors: p.authors, year: p.year, externalIds: p.externalIds || {}, paperUrl: p.paperUrl,
    })
    evidenceByPaper[p.id] = ev.ok
      ? { status: ev.status, relation: ev.relation ?? null, officialCodeUrl: ev.officialCode?.url ?? null, reproEntryNote: ev.reproEntry?.note ?? null, reproEntryUrl: ev.reproEntry?.url ?? null, quotes: (ev.quotes || []).length, cached: !!ev.cached }
      : { status: '查询失败', error: ev.error || 'unknown' }
    if (ev.ok) {
      const idx = merged.findIndex((q) => q.id === p.id)
      if (idx >= 0) merged[idx] = mergeAutoEvidence(merged[idx], ev)
    }
    console.log(`    → ${evidenceByPaper[p.id].status}`)
  }

  // 4) 排序 C：应用自动证据后重排
  const featuresC = Object.fromEntries(merged.map((p) => [p.id, computeFeatures(p, profile)]))
  const eligibleC = filterEligible(merged, { featureMap: featuresC })
  const rankedC = rankPapers(eligibleC, featuresC, strategyKey(task))
  const top3C = displayTop3(rankedC, gate)
  const { gateFallback: fallbackC } = pickFirstAndAlternates(rankedC, 2, gate)
  console.log(`  排序 C 前 3：${top3C.map((r, i) => `${i + 1}.${r.paper.title.slice(0, 36)}`).join(' | ')}${fallbackC ? '（无满足门槛候选，回退）' : ''}`)

  // 5) 三套前 3 合并去重 → 标注清单（隐藏来源；映射表单独存放）
  const top3A = papers.slice(0, 3)
  const union = []
  for (const p of [...top3A, ...top3B.map((r) => r.paper), ...top3C.map((r) => r.paper)]) {
    if (!union.some((q) => q.id === p.id)) union.push(p)
  }
  const provenance = Object.fromEntries(union.map((p) => [
    p.id,
    {
      A: top3A.some((q) => q.id === p.id) ? top3A.findIndex((q) => q.id === p.id) + 1 : null,
      B: top3B.findIndex((r) => r.paper.id === p.id) >= 0 ? top3B.findIndex((r) => r.paper.id === p.id) + 1 : null,
      C: top3C.findIndex((r) => r.paper.id === p.id) >= 0 ? top3C.findIndex((r) => r.paper.id === p.id) + 1 : null,
    },
  ]))
  const annotationList = union.map((p, i) => ({
    label: `P${i + 1}`, // 标注用匿名编号，隐藏排序来源
    title: p.title,
    year: p.year,
    venue: p.venue,
    paperUrl: p.paperUrl,
    criteria: task.passCriteria,
    criteriaVerdict: task.passCriteria.map(() => null), // 人工填写：true/false/部分
    overall: null, // 人工填写：符合 / 不符合 / 待核验
    notes: '',
  }))

  const result = {
    task: { id: task.id, kind: task.kind, userQuery: task.userQuery, searchQuery: task.searchQuery, supplementalQuery: task.supplementalQuery ?? null, yearFrom: task.yearFrom, passCriteria: task.passCriteria },
    searchedAt,
    supStatus,
    apiTop10,
    searchProvenance,
    rankingB: { gateFallback: fallbackB, top3: top3B.map((r) => ({ rank: r.rank, score: Number(r.score.toFixed(4)), ...brief(r.paper) })) },
    rankingC: { gateFallback: fallbackC, top3: top3C.map((r) => ({ rank: r.rank, score: Number(r.score.toFixed(4)), ...brief(r.paper) })) },
    evidence: evidenceByPaper,
    annotationList,       // 隐藏来源的标注清单
    provenance,           // 映射表（报告呈现时单独存放）
  }

  const outPath = path.join(DATA_DIR, `task-${task.id}.json`)
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2), 'utf8')
  console.log(`  已保存 ${path.relative(ROOT, outPath)}`)
  return result
}

const args = process.argv.slice(2)
const selected = args.length ? TASKS.filter((t) => args.includes(t.id)) : TASKS
if (!selected.length) {
  console.log(`未找到任务，可选：${TASKS.map((t) => t.id).join(', ')}`)
  process.exit(1)
}
for (const t of selected) await runTask(t)
console.log('\n完成。标注清单已输出（匿名编号），映射表见 JSON 的 provenance 字段。')
