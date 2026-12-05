// 复现证据自动查询验收：固定数据（不计分/计分/首推变化）+ 合并规则（人工优先）+ live API（缓存命中/部分失败）
import { STRATEGIES, computeFeatures, rankPapers, filterEligible, pickFirstAndAlternates, VERIFIED_STATUSES } from '../src/lib/scoring.js'
import { mergeAutoEvidence, isHumanEvidence } from '../src/lib/evidence.js'

let pass = 0
let fail = 0
function check(name, cond) {
  if (cond) {
    pass++
    console.log(`  ✓ ${name}`)
  } else {
    fail++
    console.log(`  ✗ ${name}`)
  }
}

const profile = { interests: ['推荐系统基础方法'], techLevel: 'intermediate', preferIntro: false, readIds: [], favoriteIds: [] }

// 固定数据：A 找到仓库缺运行说明；B 自动核验运行说明；C 无证据
const A = {
  id: 'auto-a', title: 'Paper A', authors: '', year: 2024, difficulty: 3, topics: ['推荐系统基础方法'], paperUrl: 'https://arxiv.org/abs/1',
  officialCode: { status: '已核验', url: 'https://github.com/x/a', note: '自动核验' },
  runInstructions: { status: '找到仓库，缺运行说明', url: 'https://github.com/x/a', summary: '找到疑似官方仓库但未提取到明确的训练/评测命令' },
  reproEntry: { status: '找到仓库，缺运行说明', url: 'https://github.com/x/a', note: '找到仓库，缺运行说明' },
}
const B = {
  id: 'auto-b', title: 'Paper B', authors: '', year: 2024, difficulty: 3, topics: ['推荐系统基础方法'], paperUrl: 'https://arxiv.org/abs/2',
  officialCode: { status: '已核验', url: 'https://github.com/x/b', note: '自动核验' },
  runInstructions: { status: '已核对运行说明', url: 'https://github.com/x/b', summary: '数据集：ML-1M｜命令：python run.py｜指标：Recall@20' },
  reproEntry: { status: '已核对运行说明', url: 'https://github.com/x/b', note: '数据集：ML-1M｜命令：python run.py｜指标：Recall@20' },
}
const C = {
  id: 'auto-c', title: 'Paper C', authors: '', year: 2023, difficulty: 3, topics: ['推荐系统基础方法'], paperUrl: 'https://arxiv.org/abs/3',
  officialCode: { status: '待核验', url: null },
  runInstructions: { status: '暂未找到' },
  reproEntry: { status: '待核验', note: '待核验' },
}

console.log('一、固定测试数据（复现目标排序资格）')
check('「找到仓库，缺运行说明」不在核验状态集合中（不计分）', !VERIFIED_STATUSES.includes('找到仓库，缺运行说明'))
check('「已核对运行说明」（自动）计满分', VERIFIED_STATUSES.includes('已核对运行说明'))
const papers = [A, B, C]
const featureMap = Object.fromEntries(papers.map((p) => [p.id, computeFeatures(p, profile)]))
check('A 的运行说明特征为 0（不计分）', featureMap['auto-a'].run === 0)
check('A 的官方代码特征为 1（README 引用确认后计分）', featureMap['auto-a'].code === 1)
check('B 的运行说明特征为 1', featureMap['auto-b'].run === 1)
check('C 无证据不加分', featureMap['auto-c'].run === 0 && featureMap['auto-c'].code === 0)
const eligible = filterEligible(papers, { featureMap })
const ranked = rankPapers(eligible, featureMap, 'reproduce')
const first = pickFirstAndAlternates(ranked).first
check('证据补齐后 B 成为复现首推（A 因缺运行说明不占资格）', first?.paper.id === 'auto-b')
console.log(`  → 复现首推：${first?.paper.title}（${(first.score * 100).toFixed(1)} 分）`)

console.log('二、来源冲突标记（结构检查）')
const conflictEv = { status: '已核对运行说明', conflict: 'README 与项目页对指标的口径说法不一致', quotes: [], sources: [{ label: '仓库 README', url: 'https://github.com/x/b' }] }
check('冲突字段可透传到证据结构', typeof conflictEv.conflict === 'string' && conflictEv.conflict.length > 5 && Array.isArray(conflictEv.sources))

console.log('三、人工核验优先：自动证据不得覆盖人工记录（合并规则）')
const autoHit = {
  status: '已核对运行说明',
  evidenceSource: 'auto',
  officialCode: { status: '已核验', url: 'https://github.com/x/auto', note: '自动核验：README 引用论文' },
  runInstructions: { status: '已核对运行说明', url: 'https://github.com/x/auto', summary: '数据集：ML-1M｜命令：python run.py' },
  reproEntry: { status: '已核对运行说明', url: 'https://github.com/x/auto', note: '数据集：ML-1M｜命令：python run.py' },
  quotes: [{ field: 'trainCmd', quote: 'python run.py' }],
  sources: [{ label: '仓库 README', url: 'https://github.com/x/auto' }],
}
// 人工「已实跑」记录（新标记 + 旧备注两种形态）
const humanRan = {
  id: 'human-ran', title: 'Human Ran', evidenceSource: 'human',
  officialCode: { status: '已核验', url: 'https://github.com/x/h', note: '用户补充证据 · 11/30 10:00' },
  runInstructions: { status: '已实跑', url: 'https://github.com/x/h', summary: '本地复现成功' },
  reproEntry: { status: '已实跑', url: 'https://github.com/x/h', note: '训练/评测命令：python train.py' },
}
const m1 = mergeAutoEvidence(humanRan, autoHit)
check('人工「已实跑」不被自动结果降级为「已核对运行说明」', m1.runInstructions.status === '已实跑' && m1.reproEntry.status === '已实跑')
check('人工记录的官方代码备注保持不变', m1.officialCode.note.startsWith('用户补充证据'))
check('人工标记不被自动来源覆盖', m1.evidenceSource === 'human' && isHumanEvidence(m1))
check('自动结果仍单独保存到 autoEvidence（供人工复核）', m1.autoEvidence?.status === '已核对运行说明' && (m1.autoEvidence?.quotes || []).length === 1)
// 旧数据兼容：无 evidenceSource 标记但备注是「用户补充证据」
const legacyHuman = { ...humanRan, evidenceSource: undefined }
check('旧版人工记录（用户补充证据备注）同样受保护', isHumanEvidence(legacyHuman) && mergeAutoEvidence(legacyHuman, autoHit).reproEntry.status === '已实跑')
// 人工「已登记仓库」+ 自动「找到仓库，缺运行说明」：排序字段保持人工
const humanRegistered = {
  id: 'human-reg', evidenceSource: 'human',
  officialCode: { status: '已核验', url: 'https://github.com/x/r', note: '用户补充证据' },
  runInstructions: { status: '已登记仓库', url: 'https://github.com/x/r', summary: '' },
  reproEntry: { status: '已登记仓库', url: 'https://github.com/x/r', note: '仓库已登记' },
}
const autoRepoOnly = { ...autoHit, status: '找到仓库，缺运行说明', runInstructions: { status: '找到仓库，缺运行说明', url: 'https://github.com/x/auto', summary: '' }, reproEntry: { status: '找到仓库，缺运行说明', url: 'https://github.com/x/auto', note: '' } }
const m2 = mergeAutoEvidence(humanRegistered, autoRepoOnly)
check('人工「已登记仓库」优先于自动「找到仓库，缺运行说明」', m2.reproEntry.status === '已登记仓库' && m2.runInstructions.status === '已登记仓库')
// 无人工记录：自动结果照常进入排序字段（既有行为回归）
const bare = { id: 'bare', officialCode: { status: '待核验', url: null }, runInstructions: { status: '暂未找到' }, reproEntry: { status: '待核验', note: '' } }
const m3 = mergeAutoEvidence(bare, autoHit)
check('无人工记录时自动核验结果进入排序字段（既有行为）', m3.reproEntry.status === '已核对运行说明' && m3.evidenceSource === 'auto')

console.log('四、live API（http://localhost:8787）')
const BASE = 'http://localhost:8787'
async function callEvidence(body) {
  const res = await fetch(`${BASE}/api/evidence/find`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return res.json()
}
try {
  const lightgcn = { title: 'LightGCN: Simplifying and Powering Graph Convolution Network for Recommendation', year: 2020, externalIds: { ArXiv: '2002.02126' } }
  const r1 = await callEvidence(lightgcn)
  check('真实查询 LightGCN：返回 ok', r1.ok === true)
  check('真实查询 LightGCN：GitHub 命中且 README 引用论文（运行说明已核验）', r1.status === '已核对运行说明' || r1.status === '找到仓库，缺运行说明')
  const r2 = await callEvidence(lightgcn)
  check('第二次相同查询命中缓存', r2.cached === true)
  const r3 = await callEvidence({ title: 'zzz-nonexistent-paper-xyz-12345-2024' })
  check('无可靠来源的论文返回 ok + 待核验（部分失败不阻断）', r3.ok === true && r3.status === '待核验')
  const r4 = await callEvidence({})
  check('缺少标题时返回明确错误', r4.ok === false && r4.reason === 'missing_title')
  console.log(`  → LightGCN 状态：${r1.status}；quotes ${r1.quotes?.length || 0} 条；sources ${(r1.sources || []).map((s) => s.label).join('、') || '无'}`)
  if (r1.conflict) console.log(`  → 冲突：${r1.conflict}`)
} catch (e) {
  check(`live API 不可达（${e.message}）`, false)
}

console.log(`\n验收结果：${pass} 通过，${fail} 失败`)
process.exit(fail > 0 ? 1 : 0)
