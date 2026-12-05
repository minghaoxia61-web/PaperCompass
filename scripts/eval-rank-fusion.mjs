import {readFileSync,writeFileSync} from 'node:fs'
import {mergeRankedSearches,mergeS2Searches,runSearchBranch} from '../server/index.mjs'
import {runParsingAgent} from '../src/lib/agents.js'
import {prioritizePapers,requestedConditions} from '../src/lib/experimentChecks.js'
import {computeFeatures,filterEligible,pickFirstAndAlternates,rankPapers,reproEntryFeature} from '../src/lib/scoring.js'

const read = name=>JSON.parse(readFileSync(new URL('../eval/data/'+name,import.meta.url)))
const cases = read('search-plan-cases.json')
const planned = read('search-plan-results.json').rows
const destination = new URL('../eval/data/rank-fusion-results.json',import.meta.url)
const titleKey = title=>title.toLowerCase().replace(/[^a-z0-9]+/g,'')
const isTarget = (paper,test)=>paper.externalIds?.ArXiv?.replace(/v\d+$/,'')===test.arxiv ||
  titleKey(paper.title)===titleKey(test.title)

function evaluate(papers,test,profile,task) {
  const features=Object.fromEntries(papers.map(paper=>[paper.id,computeFeatures(paper,profile)]))
  const order=rankPapers(filterEligible(papers,{readIds:profile.readIds,officialCodeOnly:task.officialCodeOnly}),features,task.goalType)
  const gate=task.goalType==='reproduce' ? item=>reproEntryFeature(item.paper).score===1 : null
  const {first}=pickFirstAndAlternates(order,2,gate)
  const base=first ? [first,...order.filter(item=>item.paper.id!==first.paper.id)] : order
  const ranked=prioritizePapers(base,requestedConditions(task))
  const row=ranked.findIndex(({paper})=>isTarget(paper,test))
  return {rank:row<0 ? null : row+1,
    top3:ranked.slice(0,3).map(({paper})=>({title:paper.title,origRank:paper.origRank,supRank:paper.supRank}))}
}

const rows=[]
for (const test of cases) {
  const queries=planned.find(row=>row.model===test.model).structured.queries.map(item=>item.query)
  const start=performance.now()
  const primary=await runSearchBranch(queries[0],null,['Semantic Scholar','OpenAlex'])
  if (primary.provider==='OpenAlex') await new Promise(resolve=>setTimeout(resolve,1500))
  const secondary=await runSearchBranch(queries[1],null,['OpenAlex','Semantic Scholar'])
  const a=primary.papers || []
  const b=secondary.papers || []
  const {profile,task}=runParsingAgent({text:test.question}).output
  const before=evaluate(mergeS2Searches(a,b),test,profile,task)
  const fused=mergeRankedSearches(a,b)
  const after=evaluate(fused,test,profile,task)
  const found=fused.find(paper=>isTarget(paper,test))
  rows.push({model:test.model,queries,providers:[primary.provider,secondary.provider],branchSizes:[a.length,b.length],
    seconds:Number(((performance.now()-start)/1000).toFixed(3)),
    sourceRanks:found ? [found.origRank,found.supRank] : null,before,after})
  writeFileSync(destination,JSON.stringify({capturedAt:new Date().toISOString(),rows},null,2)+'\n')
  console.log(test.model,before.rank,after.rank,rows.at(-1).sourceRanks)
}
