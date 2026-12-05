// PaperCompass 阶段二验收：结构化大模型解析 + 回退 + 召回过程解释
// 运行：node scripts/verify-phase2.mjs
import assert from 'node:assert'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractJSON, validateProfileOutput, validateFeedbackOutput, matchReadTitles, createServer } from '../server/index.mjs'
import { mergeProfileLLM, mergeFeedbackLLM, sourceBadge } from '../src/lib/llmParse.js'
import { computeFeatures, computeRecallSummary, rankPapers, filterEligible } from '../src/lib/scoring.js'
import papersData from '../src/data/papers.json' with { type: 'json' }

const PAPERS = papersData.papers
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

// ---------- 1. JSON 提取 ----------
check('extractJSON：裸 JSON', () => {
  assert.deepStrictEqual(extractJSON('{"a":1}'), { a: 1 })
})
check('extractJSON：代码块包裹+前后杂文字', () => {
  assert.deepStrictEqual(extractJSON('好的，以下是解析结果：\n```json\n{"goalType":"reproduce"}\n```\n希望有帮助'), { goalType: 'reproduce' })
})
check('extractJSON：非 JSON 输出返回 null', () => {
  assert.strictEqual(extractJSON('抱歉，我无法解析。'), null)
  assert.strictEqual(extractJSON('{"a":'), null)
})

// ---------- 2. 服务端严格校验 ----------
check('validateProfileOutput：合法输入全保留', () => {
  const v = validateProfileOutput({
    interests: ['Memory in Recommendation Agents'],
    techLevel: 'beginner',
    goalType: 'explore',
    preferIntro: true,
    officialCodeOnly: false,
    preferCode: false,
    weeklyHours: 5,
    readPaperTitles: ['Generative Agents: Interactive Simulacra of Human Behavior'],
    notes: ['识别到 Memory 兴趣'],
  })
  assert.deepStrictEqual(v.interests, ['Memory in Recommendation Agents'])
  assert.strictEqual(v.techLevel, 'beginner')
  assert.strictEqual(v.goalType, 'explore')
  assert.strictEqual(v.preferIntro, true)
  assert.strictEqual(v.weeklyHours, 5)
  assert.ok(v.readIds.includes('generative-agents-2023'), '应匹配到内置论文库标题')
  assert.deepStrictEqual(v.notes, ['识别到 Memory 兴趣'])
})
check('validateProfileOutput：非法枚举置 null、非法兴趣过滤', () => {
  const v = validateProfileOutput({
    interests: ['不存在的方向', 42],
    techLevel: 'expert',
    goalType: 'random',
    preferIntro: 'yes',
    weeklyHours: 7,
  })
  assert.deepStrictEqual(v.interests, [])
  assert.strictEqual(v.techLevel, null)
  assert.strictEqual(v.goalType, null)
  assert.strictEqual(v.preferIntro, null)
  assert.strictEqual(v.weeklyHours, null)
})
check('validateProfileOutput：库外论文名保留为 unmatchedTitles', () => {
  const v = validateProfileOutput({ readPaperTitles: ['完全不在库里的论文 XYZ'] })
  assert.deepStrictEqual(v.readIds, [])
  assert.deepStrictEqual(v.unmatchedTitles, ['完全不在库里的论文 XYZ'])
})
check('validateFeedbackOutput：非法字段置 null', () => {
  const v = validateFeedbackOutput({ goalType: 'baseline', officialCodeOnly: 1, preferCode: true, notes: ['ok'] })
  assert.strictEqual(v.goalType, null)
  assert.strictEqual(v.officialCodeOnly, null)
  assert.strictEqual(v.preferCode, true)
})
check('matchReadTitles：双向包含匹配', () => {
  const paper = PAPERS[0]
  const { ids } = matchReadTitles([paper.title])
  assert.ok(ids.includes(paper.id))
})

// ---------- 3. 客户端合并与回退 ----------
const EXAMPLE_TEXT = '我刚进入推荐系统课题组，会 Python 和基础深度学习，想了解 Memory 机制和多智能体在推荐中的应用。'
const EXAMPLE_OPTIONS = {
  interests: ['Memory in Recommendation Agents', '多智能体推荐系统'],
  techLevel: 'beginner',
  preferIntro: true,
  goalType: 'explore',
}

check('mergeProfileLLM：合法大模型输出 → source=llm，手动选项并入', () => {
  const merged = mergeProfileLLM(
    { valid: true, data: { interests: ['Skill-Evolving Recommendation Agents'], techLevel: 'intermediate', goalType: 'reproduce', preferIntro: true, officialCodeOnly: true, preferCode: true, weeklyHours: 3, readIds: [], unmatchedTitles: [], notes: ['用户希望尽快跑通 baseline'] } },
    { text: EXAMPLE_TEXT, options: EXAMPLE_OPTIONS },
  )
  assert.strictEqual(merged.source, 'llm')
  // 大模型兴趣 + 手动选项并集
  assert.ok(merged.output.profile.interests.includes('Skill-Evolving Recommendation Agents'))
  assert.ok(merged.output.profile.interests.includes('Memory in Recommendation Agents'))
  assert.strictEqual(merged.output.profile.techLevel, 'intermediate')
  assert.strictEqual(merged.output.task.goalType, 'reproduce')
  assert.strictEqual(merged.output.task.officialCodeOnly, true)
  assert.strictEqual(merged.output.profile.weeklyHours, 3)
  assert.ok(merged.notes[0].includes('大模型'))
})
check('mergeProfileLLM：非法大模型输出 → 回退规则解析，结构与规则版一致', () => {
  const merged = mergeProfileLLM({ valid: false, reason: 'llm_timeout' }, { text: EXAMPLE_TEXT, options: EXAMPLE_OPTIONS })
  assert.strictEqual(merged.source, 'rules')
  assert.strictEqual(merged.sourceReason, 'llm_timeout')
  const base = merged.output
  assert.ok(base.profile.interests.length > 0, '规则版应识别出兴趣')
  assert.ok(merged.notes.some((s) => s.includes('回退')) || sourceBadge(merged).label === '规则回退', 'notes/徽章应标注回退')
})
check('mergeProfileLLM：非法枚举不落库（LLM techLevel 无效时用规则值）', () => {
  const merged = mergeProfileLLM(
    { valid: true, data: { interests: [], techLevel: 'god', goalType: null, weeklyHours: 99 } },
    { text: EXAMPLE_TEXT, options: EXAMPLE_OPTIONS },
  )
  assert.strictEqual(merged.output.profile.techLevel, 'beginner')
  assert.strictEqual(merged.output.task.goalType, 'explore')
  assert.strictEqual(merged.output.profile.weeklyHours, 5)
})
check('mergeFeedbackLLM：合法反馈 → goalType 切换 reproduce；回退路径保持规则行为', () => {
  const currentTask = { goalType: 'explore', text: 'x', officialCodeOnly: false, preferCode: false }
  const llm = mergeFeedbackLLM(
    { valid: true, data: { goalType: 'reproduce', officialCodeOnly: false, preferCode: true, notes: ['本周目标变为跑通 baseline'] } },
    { text: '这周想跑通一个 baseline', currentTask },
  )
  assert.strictEqual(llm.source, 'llm')
  assert.strictEqual(llm.output.task.goalType, 'reproduce')
  assert.strictEqual(llm.output.task.preferCode, true)

  const fallback = mergeFeedbackLLM({ valid: false, reason: 'unreachable' }, { text: '这周想跑通一个 baseline', currentTask })
  assert.strictEqual(fallback.source, 'rules')
  assert.strictEqual(fallback.output.task.goalType, 'reproduce', '规则版也应识别 baseline 语义')
})
check('sourceBadge：llm/rules 徽章文案', () => {
  assert.strictEqual(sourceBadge({ source: 'llm' }).label, '大模型')
  const b = sourceBadge({ source: 'rules', sourceReason: 'no_api_key' })
  assert.strictEqual(b.label, '规则回退')
  assert.ok(b.title.includes('未配置大模型'))
})

// ---------- 4. 召回过程摘要 ----------
check('computeRecallSummary：无过滤时全部入选、filtered 为空', () => {
  const s = computeRecallSummary({ papers: PAPERS, readIds: [], skippedIds: [] })
  assert.strictEqual(s.total, PAPERS.length)
  assert.strictEqual(s.eligibleCount, PAPERS.length)
  assert.strictEqual(s.filtered.length, 0)
})
check('computeRecallSummary：已读 + 跳过 + 硬过滤原因逐篇标注', () => {
  const verifiedPaper = PAPERS.find((p) => p.officialCode?.status === '已核验')
  const noCodePaper = PAPERS.find((p) => !p.officialCode || p.officialCode.status !== '已核验')
  const s = computeRecallSummary({
    papers: PAPERS,
    readIds: [verifiedPaper.id],
    skippedIds: [noCodePaper.id],
    officialCodeOnly: true,
  })
  const readFiltered = s.filtered.find((f) => f.id === verifiedPaper.id)
  assert.ok(readFiltered && readFiltered.reason.includes('已读'))
  const skip = s.filtered.find((f) => f.id === noCodePaper.id)
  assert.ok(skip && skip.reason.includes('跳过'))
  const hard = s.filtered.find((f) => f.id !== verifiedPaper.id && f.id !== noCodePaper.id && f.reason.includes('硬过滤'))
  assert.ok(hard, '硬过滤应拦截未核验代码论文')
  assert.ok(s.eligibleCount < PAPERS.length)
  // 确定性：同样输入两次结果一致
  const s2 = computeRecallSummary({
    papers: PAPERS,
    readIds: [verifiedPaper.id],
    skippedIds: [noCodePaper.id],
    officialCodeOnly: true,
  })
  assert.deepStrictEqual(s, s2)
})
check('召回→排序链路与阶段一一致：候选数与 filterEligible 对齐', () => {
  const profile = { interests: ['Memory in Recommendation Agents'], techLevel: 'beginner', preferIntro: true, weeklyHours: 5, readIds: [], favoriteIds: [] }
  const featureMap = Object.fromEntries(PAPERS.map((p) => [p.id, computeFeatureShim(p, profile)]))
  const eligible = filterEligible(PAPERS, { readIds: [], skippedIds: [], officialCodeOnly: false, featureMap })
  const s = computeRecallSummary({ papers: PAPERS, readIds: [], skippedIds: [], officialCodeOnly: false, featureMap })
  assert.strictEqual(s.eligibleCount, eligible.length)
  const ranked = rankPapers(eligible, featureMap, 'explore')
  assert.strictEqual(ranked.length, s.eligibleCount)
})

function computeFeatureShim(paper, profile) {
  return computeFeatures(paper, profile)
}

// ---------- 5. 端到端：服务进程（无 key → 立即回退信号） ----------
const PORT = 8790
const server = createServer()
await new Promise((resolve) => server.listen(PORT, resolve))

await check('端到端 /api/health：无 key 时 llm=false', async () => {
  const res = await fetch(`http://localhost:${PORT}/api/health`)
  const j = await res.json()
  assert.strictEqual(j.ok, true)
  assert.strictEqual(j.llm, false)
})
await check('端到端 /api/parse：无 key → ok=false reason=no_api_key（前端据此秒回退规则）', async () => {
  const t0 = Date.now()
  const res = await fetch(`http://localhost:${PORT}/api/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'profile', text: EXAMPLE_TEXT, options: EXAMPLE_OPTIONS }),
  })
  const j = await res.json()
  assert.strictEqual(j.ok, false)
  assert.strictEqual(j.reason, 'no_api_key')
  assert.ok(Date.now() - t0 < 1000, `无 key 路径应即时返回，实际 ${Date.now() - t0}ms`)
})
await check('端到端 /api/parse：反馈模式同样回退', async () => {
  const res = await fetch(`http://localhost:${PORT}/api/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'feedback', text: '这周想跑通一个 baseline', currentTask: { goalType: 'explore', officialCodeOnly: false, preferCode: false } }),
  })
  const j = await res.json()
  assert.strictEqual(j.ok, false)
  assert.strictEqual(j.reason, 'no_api_key')
})
await check('端到端 /api/parse：坏请求 → 400 bad_request', async () => {
  const res = await fetch(`http://localhost:${PORT}/api/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'profile' }),
  })
  assert.strictEqual(res.status, 400)
  const j = await res.json()
  assert.strictEqual(j.reason, 'bad_request')
})

server.close()
server.closeAllConnections?.()

console.log(results.join('\n'))
const pass = results.filter((r) => r.startsWith('PASS')).length
const fail = results.filter((r) => r.startsWith('FAIL')).length
console.log(`\n阶段二验收：${pass} 通过，${fail} 失败，共 ${results.length} 项`)
if (fail > 0) process.exit(1)
