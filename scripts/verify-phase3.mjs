// PaperCompass 阶段三验收：联网召回（Semantic Scholar）主流程
// 运行：node scripts/verify-phase3.mjs
import assert from 'node:assert'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateSearchInput, mapS2Paper, dedupeS2Papers } from '../server/index.mjs'
import { buildSearchQuery, extractYearFrom, runParsingAgent, runFeedbackParsingAgent, ALL_PAPERS } from '../src/lib/agents.js'
import { computeFeatures, rankPapers, pickFirstAndAlternates, reproEntryFeature } from '../src/lib/scoring.js'
import { mergeFeedbackLLM } from '../src/lib/llmParse.js'

const results = []
let n = 0
async function check(name, fn) {
  n += 1
  const label = `#${n} ${name}`
  try {
    await fn()
    results.push(`PASS ${label}`)
  } catch (e) {
    results.push(`FAIL ${label}\n     ${e.message}`)
    process.exitCode = 1
  }
}

// ---------- 1. 检索输入校验 ----------
await check('validateSearchInput：合法 query + yearFrom', async () => {
  const v = validateSearchInput({ query: ' agentic recommender system ', yearFrom: 2024 })
  assert.deepStrictEqual(v, { query: 'agentic recommender system', yearFrom: 2024 })
})
await check('validateSearchInput：非法输入拒绝', async () => {
  assert.strictEqual(validateSearchInput({ query: 'a' }), null)
  assert.strictEqual(validateSearchInput({ query: 'ok', yearFrom: 1800 }), null)
  assert.strictEqual(validateSearchInput({}), null)
})

// ---------- 2. S2 结果映射 ----------
await check('mapS2Paper：DOI > arXiv > PDF > S2 url 的原文链接优先级', async () => {
  const base = { paperId: 'p1', title: 'T', year: 2024, authors: [{ name: 'A' }, { name: 'B' }] }
  assert.strictEqual(mapS2Paper({ ...base, externalIds: { DOI: '10.1/x', ArXiv: '2401.1' } }, 1).paperUrl, 'https://doi.org/10.1/x')
  assert.strictEqual(mapS2Paper({ ...base, externalIds: { ArXiv: '2401.1' } }, 1).paperUrl, 'https://arxiv.org/abs/2401.1')
  assert.strictEqual(mapS2Paper({ ...base, openAccessPdf: { url: 'https://pdf' } }, 1).paperUrl, 'https://pdf')
  assert.strictEqual(mapS2Paper({ ...base, url: 'https://s2' }, 1).paperUrl, 'https://s2')
  assert.strictEqual(mapS2Paper({ paperId: 'p2', title: 'T' }, 1).paperUrl, null)
})
await check('mapS2Paper：核验状态全部标注为待核验/暂未找到（复现规则不误触发）', async () => {
  const p = mapS2Paper({ paperId: 'p1', title: 'T', abstract: 'abs', authors: [], externalIds: {} }, 1, { searchQuery: 'q', yearFrom: 2024 })
  assert.strictEqual(p.officialCode.status, '待核验')
  assert.strictEqual(p.reproEntry.status, '待核验')
  assert.strictEqual(p.reproEntry.score === undefined, true)
  assert.strictEqual(p.abstract, 'abs')
  assert.strictEqual(p.abstractSource, 'Semantic Scholar')
  assert.strictEqual(p.difficultyKnown, false)
  assert.deepStrictEqual(p.topics, [])
  assert.strictEqual(p.searchQuery, 'q')
})
await check('mapS2Paper：相关性衰减（第 1 名 1.0，线性递减，下限 0.55）', async () => {
  assert.strictEqual(mapS2Paper({ paperId: 'a', title: 'T' }, 1).relevanceScore, 1)
  assert.strictEqual(mapS2Paper({ paperId: 'b', title: 'T' }, 5).relevanceScore, 0.8)
  assert.strictEqual(mapS2Paper({ paperId: 'c', title: 'T' }, 20).relevanceScore, 0.55)
  assert.strictEqual(mapS2Paper({ title: 'no id' }, 1), null)
  assert.strictEqual(mapS2Paper({ paperId: 'x' }, 1), null)
})

// ---------- 3. 去重 ----------
await check('dedupeS2Papers：paperId/DOI/arXiv 三重去重，保序', async () => {
  const items = [
    { paperId: 'A', title: 'T1', externalIds: { DOI: '10.1/a' } },
    { paperId: 'B', title: 'dup-doi', externalIds: { DOI: '10.1/A' } }, // DOI 大小写不敏感重复
    { paperId: 'C', title: 'T2', externalIds: { ArXiv: '2401.9' } },
    { paperId: 'D', title: 'dup-arxiv', externalIds: { ArXiv: '2401.9' } },
    { paperId: 'A', title: 'dup-id' },
    { title: 'no-id' },
  ]
  const out = dedupeS2Papers(items)
  assert.deepStrictEqual(out.map((x) => x.paperId), ['A', 'C'])
})

// ---------- 4. 需求解析：检索词与年份下限 ----------
await check('extractYearFrom：「2024 年以后」→ 2024；无年份词 → null', async () => {
  assert.strictEqual(extractYearFrom('想找 2024 年以后做推荐系统 Agent 的论文'), 2024)
  assert.strictEqual(extractYearFrom('最近三年的 LLM 推荐'), null)
  assert.strictEqual(extractYearFrom('2024 年以来的 memory 论文'), 2024)
  assert.strictEqual(extractYearFrom('随便看看'), null)
})
await check('buildSearchQuery：方向标签 → 英文检索词；手动兴趣标签兜底', async () => {
  assert.strictEqual(buildSearchQuery({ text: '做推荐系统 Agent', matchedTags: ['Agentic Recommender Systems'] }), 'agentic recommender system')
  assert.strictEqual(buildSearchQuery({ text: '看论文', interestTags: ['Memory in Recommendation Agents'] }), 'memory recommendation agent')
  assert.strictEqual(buildSearchQuery({ text: 'abc def', matchedTags: [], interestTags: [] }), 'abc def')
  assert.strictEqual(buildSearchQuery({ text: '随便', matchedTags: [], interestTags: [] }), null)
})
await check('runParsingAgent：task 携带 searchQuery/yearFrom 并写入 notes', async () => {
  const parsed = runParsingAgent({ text: '想找 2024 年以后做推荐系统 Agent 的论文，最好能跑 baseline', options: {} })
  assert.strictEqual(parsed.output.task.yearFrom, 2024)
  assert.ok(parsed.output.task.searchQuery.includes('agentic'), `实际：${parsed.output.task.searchQuery}`)
  assert.strictEqual(parsed.output.task.goalType, 'reproduce')
  assert.ok(parsed.notes.some((s) => s.includes('联网检索词')))
})
await check('runFeedbackParsingAgent：只改目标 → scope=goal；改主题 → scope=topic 带新检索词', async () => {
  const current = { goalType: 'explore', text: 'x', officialCodeOnly: false, preferCode: false, searchQuery: 'agentic recommender system', yearFrom: 2024 }
  const goalOnly = runFeedbackParsingAgent({ text: '这周想跑通一个 baseline', currentTask: current })
  assert.strictEqual(goalOnly.output.scope, 'goal')
  assert.strictEqual(goalOnly.output.task.searchQuery, current.searchQuery, '同批重排不改检索词')

  const topic = runFeedbackParsingAgent({ text: '改看 LLM-based Recommendation 的论文', currentTask: current })
  assert.strictEqual(topic.output.scope, 'topic')
  assert.ok(topic.output.task.searchQuery.includes('large language model'), `实际：${topic.output.task.searchQuery}`)
})
await check('mergeFeedbackLLM：大模型 scope=topic 时输出新检索词；scope 未给时按变化推断', async () => {
  const current = { goalType: 'explore', text: 'x', officialCodeOnly: false, preferCode: false, searchQuery: 'agentic recommender system', yearFrom: null }
  const explicit = mergeFeedbackLLM(
    { valid: true, data: { scope: 'topic', searchQuery: 'graph neural network recommendation', yearFrom: 2023, notes: [] } },
    { text: '改看 GNN 推荐', currentTask: current },
  )
  assert.strictEqual(explicit.output.scope, 'topic')
  assert.strictEqual(explicit.output.task.searchQuery, 'graph neural network recommendation')
  assert.strictEqual(explicit.output.task.yearFrom, 2023)

  const inferred = mergeFeedbackLLM(
    { valid: true, data: { goalType: null, officialCodeOnly: null, preferCode: null, searchQuery: 'multi-agent recommendation', notes: [] } },
    { text: '改主题', currentTask: current },
  )
  assert.strictEqual(inferred.output.scope, 'topic')
})

// ---------- 5. 联网结果进入现有排序与首推规则 ----------
const profile = { interests: [], techLevel: 'beginner', preferIntro: false, weeklyHours: 5, readIds: [], favoriteIds: [] }
await check('联网论文复用排序：主题分来自相关性，代码/入口待核验不加分', async () => {
  const papers = ['agentic recommender system', 'memory recommendation agent'].flatMap((q, qi) =>
    [1, 2, 3].map((r) => mapS2Paper({ paperId: `${qi}${r}`, title: `Paper ${qi}-${r}`, year: 2024 + r, authors: [], externalIds: {} }, r, { searchQuery: q })),
  )
  const featureMap = Object.fromEntries(papers.map((p) => [p.id, computeFeatures(p, profile)]))
  const ranked = rankPapers(papers, featureMap, 'explore')
  assert.strictEqual(ranked.length, papers.length)
  // 相关性第 1 的论文主题分 1.0，应排最前（其余特征相同）
  assert.strictEqual(ranked[0].paper.title, 'Paper 0-1')

  // 复现任务：全部入口待核验 → gate 回退到综合匹配分最高者
  const gate = (item) => reproEntryFeature(item.paper).score === 1
  const { first, gateApplied, gateFallback } = pickFirstAndAlternates(rankPapers(papers, featureMap, 'reproduce'), 2, gate)
  assert.strictEqual(gateApplied, true)
  assert.strictEqual(gateFallback, true)
  assert.strictEqual(first.paper.title, 'Paper 0-1')
})
await check('本地一键体验路径不受影响：内置库仍可单独运行', async () => {
  const parsed = runParsingAgent({ text: '随便看看入门论文', options: { interests: ['Memory in Recommendation Agents'] } })
  const featureMap = Object.fromEntries(ALL_PAPERS.map((p) => [p.id, computeFeatures(p, parsed.output.profile)]))
  const ranked = rankPapers(ALL_PAPERS, featureMap, 'explore')
  assert.strictEqual(ranked.length, ALL_PAPERS.length)
})

console.log(results.join('\n'))
const pass = results.filter((r) => r.startsWith('PASS')).length
const fail = results.filter((r) => r.startsWith('FAIL')).length
console.log(`\n阶段三验收：${pass} 通过，${fail} 失败，共 ${results.length} 项`)
if (fail > 0) process.exit(1)
