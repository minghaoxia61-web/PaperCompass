// E2E（真实请求）：S2 联网搜索 → 自动证据「已核对运行说明」→ 合并 → 复现策略换推 → 对比表字段
import { computeFeatures, filterEligible, rankPapers, pickFirstAndAlternates } from '../src/lib/scoring.js'
import { mergeAutoEvidence, isHumanEvidence } from '../src/lib/evidence.js'

const BASE = 'http://localhost:8787'
let pass = 0, fail = 0
function check(name, cond) { (cond ? pass++ : fail++); console.log(`  ${cond ? '✓' : '✗'} ${name}`) }

async function post(path, body) {
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return res.json()
}

// 1) 真实联网搜索（与用户在首页检索等价）
console.log('一、真实 S2 联网搜索')
const search = await post('/api/papers/search', { query: 'LightGCN graph convolution recommendation', yearFrom: 2019 })
check('搜索返回 ok', search.ok === true)
check('候选集非空', (search.papers || []).length > 0)
const papers = search.papers
console.log(`  → 候选 ${papers.length} 篇；前 3：${papers.slice(0, 3).map((p) => p.title.slice(0, 40)).join(' | ')}`)

// 2) 找到 LightGCN（或用首篇兜底）并查询自动证据（真实请求，README 引用核验 + LLM 提取）
console.log('二、自动证据：找到可核对的训练/评测说明')
const target = papers.find((p) => /LightGCN/i.test(p.title)) || papers[0]
console.log(`  → 目标论文：${target.title.slice(0, 60)}（id ${target.id}）`)
const evidence = await post('/api/evidence/find', { title: target.title, authors: target.authors, year: target.year, externalIds: target.externalIds || {}, paperUrl: target.paperUrl })
check('证据返回 ok', evidence.ok === true)
check('状态为「已核对运行说明」（自动找到可核对的运行说明）', evidence.status === '已核对运行说明')
check('关系判定为 official', evidence.relation === 'official')
check('提取到训练/评测命令与数据集', Boolean(evidence.reproEntry?.note?.includes('命令：') && evidence.reproEntry?.note?.includes('数据集：')))
check('引文逐字校验通过（quotes 非空）', (evidence.quotes || []).length > 0)
console.log(`  → ${evidence.status}：${String(evidence.reproEntry?.note).slice(0, 90)}…`)

// 3) 合并进会话（无人工记录）→ 复现策略重排 → 换推
console.log('三、换推：合并证据后复现首推变化')
const profile = { interests: [], techLevel: 'intermediate', preferIntro: false, readIds: [], favoriteIds: [] }
const before = Object.fromEntries(papers.map((p) => [p.id, computeFeatures(p, profile)]))
const rankedBefore = rankPapers(filterEligible(papers, { featureMap: before }), before, 'reproduce')
const firstBefore = pickFirstAndAlternates(rankedBefore).first
const merged = papers.map((p) => (p.id === target.id ? mergeAutoEvidence(p, evidence) : p))
check('合并后目标论文获得核验状态（人工优先规则未破坏）', merged.find((p) => p.id === target.id).reproEntry.status === '已核对运行说明')
check('合并未覆盖人工记录标记（该论文无人工记录）', !isHumanEvidence(merged.find((p) => p.id === target.id)) || evidence.status === undefined)
const after = Object.fromEntries(merged.map((p) => [p.id, computeFeatures(p, profile)]))
const rankedAfter = rankPapers(filterEligible(merged, { featureMap: after }), after, 'reproduce')
const firstAfter = pickFirstAndAlternates(rankedAfter).first
console.log(`  → 换推前首推：${firstBefore.paper.title.slice(0, 45)}（rank ${rankedBefore.findIndex((r) => r.paper.id === target.id) + 1}）`)
console.log(`  → 换推后首推：${firstAfter.paper.title.slice(0, 45)}；目标论文 rank ${rankedAfter.findIndex((r) => r.paper.id === target.id) + 1}`)
check('目标论文进入复现首推（换推触发）', firstAfter.paper.id === target.id)

// 4) 对比表字段（与 CompareModal 同一 pick 逻辑）
console.log('四、对比表字段（CompareModal pick 逻辑）')
const tp = merged.find((p) => p.id === target.id)
const pickDataset = (p) => (p.reproEntry?.note?.includes('数据集：') ? p.reproEntry.note.split('｜').find((s) => s.startsWith('数据集：'))?.slice(4) : null)
const pickCmd = (p) => (p.reproEntry?.note?.includes('命令：') ? p.reproEntry.note.split('｜').find((s) => s.startsWith('命令：'))?.slice(3) : null)
const pickMetric = (p) => (p.reproEntry?.note?.includes('指标：') ? p.reproEntry.note.split('｜').find((s) => s.startsWith('指标：'))?.slice(3) : null)
check('官方实现单元格有值', Boolean(tp.officialCode?.url))
check('数据集单元格有值', Boolean(pickDataset(tp)))
check('训练或评测入口单元格有值（带仓库链接）', Boolean(pickCmd(tp) && tp.reproEntry.url))
check('指标单元格有值', Boolean(pickMetric(tp)))
check('复现状态行显示「已核对运行说明 · 具备复现首推资格」', tp.reproEntry.status === '已核对运行说明')
console.log(`  → 数据集：${pickDataset(tp)}｜命令：${String(pickCmd(tp)).slice(0, 70)}…｜指标：${pickMetric(tp)}`)

console.log(`\nE2E 结果：${pass} 通过，${fail} 失败`)
process.exit(fail > 0 ? 1 : 0)
