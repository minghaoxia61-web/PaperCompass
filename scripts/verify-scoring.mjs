// 排序验收脚本：
// 1. 计划书第七节的两条合成测试数据（探索 73.15/72.25，复现 55.45/80.75）
// 2. 真实论文库在示例画像下，两种策略产生至少两篇未过滤论文换位
import { STRATEGIES, scorePaper, rankPapers, computeFeatures, filterEligible, pickFirstAndAlternates, reproEntryFeature } from '../src/lib/scoring.js'
import papersData from '../src/data/papers.json' with { type: 'json' }

let failed = 0
function assert(cond, msg) {
  if (cond) {
    console.log('  PASS  ' + msg)
  } else {
    failed++
    console.error('  FAIL  ' + msg)
  }
}
function close(x, expected) {
  return Math.abs(x - expected) < 1e-9
}

// ---- 测试 1：计划书合成数据 ----
console.log('[1] 计划书第七节合成测试数据')
const A = { paperId: 'A', topic: 0.97, difficulty: 0.9, code: 0, run: 0, recency: 0.7 }
const B = { paperId: 'B', topic: 0.75, difficulty: 0.7, code: 1, run: 1, recency: 0.1 }
const sA_explore = scorePaper(A, STRATEGIES.explore.weights).total
const sB_explore = scorePaper(B, STRATEGIES.explore.weights).total
const sA_repro = scorePaper(A, STRATEGIES.reproduce.weights).total
const sB_repro = scorePaper(B, STRATEGIES.reproduce.weights).total
assert(close(sA_explore, 0.7315), `探索策略 A = ${sA_explore * 100} 分（期望 73.15）`)
assert(close(sB_explore, 0.7225), `探索策略 B = ${sB_explore * 100} 分（期望 72.25）`)
assert(close(sA_repro, 0.5545), `复现策略 A = ${sA_repro * 100} 分（期望 55.45）`)
assert(close(sB_repro, 0.8075), `复现策略 B = ${sB_repro * 100} 分（期望 80.75）`)
assert(sA_explore > sB_explore && sA_repro < sB_repro, '两种策略下 A/B 排序发生换位')

// ---- 测试 2：真实论文库 + 示例画像 ----
console.log('[2] 真实论文库两策略排名对照（一键体验示例画像）')
const profile = {
  interests: ['Memory in Recommendation Agents', '多智能体推荐系统'],
  techLevel: 'beginner',
  preferIntro: true,
}
const papers = papersData.papers
const featureMap = Object.fromEntries(papers.map((p) => [p.id, computeFeatures(p, profile)]))
const eligible = filterEligible(papers, { readIds: [], skippedIds: [], officialCodeOnly: false, featureMap })
const expRanked = rankPapers(eligible, featureMap, 'explore')
const repRanked = rankPapers(eligible, featureMap, 'reproduce')

console.log('  探索方向 排名:')
expRanked.forEach((r) => console.log(`    #${r.rank}  ${r.paper.id}  ${r.score * 100} 分`))
console.log('  本周复现 排名:')
repRanked.forEach((r) => console.log(`    #${r.rank}  ${r.paper.id}  ${r.score * 100} 分`))

assert(expRanked.length === papers.length, `候选未误删（${expRanked.length}/${papers.length}）`)

// 找出换位的论文（未过滤 → 两边都应出现）
const expRankById = Object.fromEntries(expRanked.map((r) => [r.paper.id, r.rank]))
const repRankById = Object.fromEntries(repRanked.map((r) => [r.paper.id, r.rank]))
const swaps = papers
  .map((p) => p.id)
  .filter((id) => expRankById[id] !== repRankById[id])
console.log(`  发生名次变化的论文 ${swaps.length} 篇: ${swaps.join(', ')}`)
assert(swaps.length >= 2, '至少两篇未过滤论文发生换位')

// 前 3 名内必须有换位（演示主诉求：原第 3 升至第 1）
const top3ids = new Set(expRanked.slice(0, 3).map((r) => r.paper.id).concat(repRanked.slice(0, 3).map((r) => r.paper.id)))
const top3Swaps = [...top3ids].filter((id) => expRankById[id] !== repRankById[id])
console.log(`  前 3 名内名次变化: ${top3Swaps.join(', ')}`)
assert(top3Swaps.length >= 2, '前 3 名内至少两篇论文换位（重排对照验收）')

// 复现策略首推必须有已核验代码
const repFirst = repRanked[0]
assert(repFirst.features.code === 1, `复现策略首推（${repFirst.paper.id}）具有已核验官方代码`)

// ---- 测试 3：硬过滤 + 空结果 ----
console.log('[3] 硬过滤与空结果')
const onlyCode = filterEligible(papers, { readIds: [], skippedIds: [], officialCodeOnly: true, featureMap })
console.log(`  只看已核验官方代码: ${onlyCode.length} 篇`)
assert(onlyCode.every((p) => featureMap[p.id].code === 1), '硬过滤结果全部具有已核验代码')

const readAll = papers.map((p) => p.id)
const empty = filterEligible(papers, { readIds: readAll, skippedIds: [], officialCodeOnly: false, featureMap })
assert(empty.length === 0, '全部已读时候选为空（空结果分支）')

// ---- 测试 4：复现任务首推资格（「推荐实验运行入口」已核验）----
console.log('[4] 复现任务首推资格（reproEntry）')
const reproGate = (item) => reproEntryFeature(item.paper).score === 1

// 探索策略：无资格门槛，首推 = 综合匹配分最高者
const expPick = pickFirstAndAlternates(expRanked, 2, null)
assert(expPick.first === expRanked[0], '探索策略下首推为综合匹配分最高者')
assert(expPick.alternates.length === 2 && !expPick.alternates.includes(expPick.first), '备选为其余候选中前两名且不含首推')

// 复现策略：首推必须提供已核验的推荐实验运行入口
const repPick = pickFirstAndAlternates(repRanked, 2, reproGate)
console.log(`  复现策略原第 1 名: ${repRanked[0].paper.id}（入口 ${reproEntryFeature(repRanked[0].paper).status}）`)
console.log(`  资格过滤后首推: ${repPick.first.paper.id}（第 ${repPick.first.rank} 名，入口 ${reproEntryFeature(repPick.first.paper).status}）`)
assert(reproEntryFeature(repPick.first.paper).score === 1, '复现策略首推的「推荐实验运行入口」已核验')

// 演示路径：原第 1 名若无推荐实验入口，首推必须换人（如 LightGCN）
const topScored = repRanked[0]
if (reproEntryFeature(topScored.paper).score === 0) {
  assert(repPick.first !== topScored, `得分最高但无实验入口的《${topScored.paper.title}》不占首推（首推换人）`)
  assert(
    repPick.first.score >= (repRanked.filter(reproGate)[0]?.score ?? 0) - 1e-9,
    '首推是满足资格候选中综合匹配分最高者',
  )
}

// 无任何候选满足资格时回退
const noEntryPapers = papers.map((p) => ({ ...p, reproEntry: { status: '暂未找到', note: '', verifiedDate: null } }))
const noEntryMap = Object.fromEntries(noEntryPapers.map((p) => [p.id, featureMap[p.id]]))
const noEntryRanked = rankPapers(noEntryPapers, noEntryMap, 'reproduce')
const fallbackPick = pickFirstAndAlternates(noEntryRanked, 2, reproGate)
assert(fallbackPick.first === noEntryRanked[0] && fallbackPick.gateFallback, '无候选满足资格时按综合匹配分回退首推')

// 资格字段完整性：每篇论文都有可核验的 reproEntry 标注
assert(papers.every((p) => ['已核验', '待核验', '暂未找到'].includes(p.reproEntry?.status)), '14 篇论文均有 reproEntry 核验状态标注')
const entryVerified = papers.filter((p) => p.reproEntry.status === '已核验')
console.log(`  已核验推荐实验入口: ${entryVerified.map((p) => p.id).join(', ')}`)
assert(entryVerified.length >= 2, '至少两篇论文具备已核验的推荐实验运行入口')

console.log(failed === 0 ? '\n全部验收通过 ✓' : `\n${failed} 项验收失败 ✗`)
process.exit(failed === 0 ? 0 : 1)
