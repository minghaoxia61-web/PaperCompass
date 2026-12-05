// Offline 2×2 replay on the same archived ten candidates for each task.
import { conditionEvidence } from '../src/lib/experimentChecks.js'
import {readFileSync} from 'node:fs'
import {computeFeatures, rankPapers, pickFirstAndAlternates} from '../src/lib/scoring.js'
const tasks = ['T3','T4','T5','V1','V2']
const profile = {interests:[],techLevel:'intermediate'}
console.log('# 补充查询与查证范围的冻结快照实验\n')
console.log('复算命令为 `node scripts/eval-ablation.mjs`。每题固定使用第二轮合并前十的存档。单查询组只保留标为主查询的行，因去重仅保留首次来源，单查询池可能偏小。这项实验衡量存档内可归因的变化。V1、V2 沿用原验收题。\n')
console.log('命中指报告人工确认完全符合的论文（本批仅 T4 的 NewsReX）。风险项指人工确认仅部分符合、但获得复现首推资格的 LISRec。缺少快照的查证保留为未知。\n')
console.log('|任务|检索|查证上限|候选数|前十命中|前三命中|风险首推|缺查证快照|\n|---|---|---:|---:|---:|---:|---:|---:|')
for (const task of tasks) {
  const data = JSON.parse(readFileSync(new URL('../eval/data/task-'+task+'.json',import.meta.url)))
  const good = p => task==='T4' && /^NewsReX:/i.test(p.title)
  for (const multi of [false,true]) for (const depth of [5,8]) {
    const pool = data.apiTop10.filter(p=>multi || p.from==='orig').map((p,i)=>({...p,topics:[],difficulty:3,relevanceScore:Math.max(.55,1-i*.05)}))
    const rank = papers => rankPapers(papers,Object.fromEntries(papers.map(p=>[p.id,computeFeatures(p,profile)])),'reproduce')
    const checked = rank(pool).slice(0,depth)
    for (const {paper} of checked) {
      const ev = data.evidence[paper.id]
      if (ev?.status==='已核对运行说明') {
        paper.reproEntry={status:ev.status}
        paper.officialCode={status:'已核验',url:ev.officialCodeUrl}
        paper.runInstructions={status:ev.status}
      }
    }
    const {first,alternates} = pickFirstAndAlternates(rank(pool),2,r=>r.paper.reproEntry?.status==='已核对运行说明')
    const top=[first,...alternates].filter(Boolean)
    const risk = task==='T5' && /^LISRec:/i.test(first?.paper.title) && first.paper.reproEntry
    console.log('|'+[task,multi?'双查询':'主查询',depth,pool.length,+pool.some(good),+top.some(r=>good(r.paper)),risk?1:0,checked.filter(r=>!data.evidence[r.paper.id]).length].join('|')+'|')
  }
}
console.log('\nT4 的 NewsReX 在本次存档中为补充查询第 3、合并第 6。T5 的风险示例说明，运行说明可影响名次，数据集和指标仍须独立核验。风险列只统计已标注案例，不估算总体误报率。')


const cases = JSON.parse(readFileSync(new URL('../eval/data/condition-labels.json',import.meta.url)))
console.log('\n## 首屏证据字段核验\n')
console.log('仅以冻结的摘录为依据，逐项检查数据集、命令框架和指标。测试标签针对摘录覆盖范围，不能外推到整篇论文。\n')
console.log('|论文|有依据项|正确识别|缺证项|误标有依据|\n|---|---:|---:|---:|---:|')
for (const item of cases) {
  const checks=conditionEvidence({autoEvidence:{quotes:item.quotes,sources:[{url:item.url}]}},item.labels)
  const positives=item.labels.filter(label=>label.supported).length
  const confirmed=checks.filter((check,i)=>check.ok && item.labels[i].supported).length
  const falsePositives=checks.filter((check,i)=>check.ok && !item.labels[i].supported).length
  console.log('|'+[item.paper,positives,confirmed,checks.length-positives,falsePositives].join('|')+'|')
}
