import {readFileSync,writeFileSync} from 'node:fs'
import {mergeProfileLLM} from '../src/lib/llmParse.js'
import {conditionOverview,prioritizePapers,requestedConditions} from '../src/lib/experimentChecks.js'
import {computeFeatures,filterEligible,pickFirstAndAlternates,rankPapers,reproEntryFeature} from '../src/lib/scoring.js'

const read = file=>JSON.parse(readFileSync(new URL('../eval/data/'+file,import.meta.url)))
const cases = read('search-plan-cases.json')
const prior = read('holdout-cases.json')
const target = new URL('../eval/data/search-plan-results.json',import.meta.url)
const normalize = title=>title.toLowerCase().replace(/[^a-z0-9]/g,'')
const hit = (papers,test)=>papers.findIndex(paper=>String(paper.externalIds?.ArXiv || '').replace(/v\d+$/,'')===test.arxiv ||
  normalize(paper.title)===normalize(test.title))+1 || null
const compact = paper=>({id:paper.id,title:paper.title})

async function post(path,body) {
  const start=performance.now()
  let data
  try {
    const response=await fetch('http://localhost:8787'+path,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(65000)})
    data=await response.json()
  } catch(error) {data={ok:false,reason:error.name}}
  return {data,seconds:Number(((performance.now()-start)/1000).toFixed(3))}
}

function rank(papers,task,profile,conditions) {
  const eligible=filterEligible(papers,{readIds:profile.readIds,officialCodeOnly:task.officialCodeOnly})
  const features=Object.fromEntries(papers.map(paper=>[paper.id,computeFeatures(paper,profile)]))
  const order=rankPapers(eligible,features,task.goalType)
  const gate=task.goalType==='reproduce' ? item=>reproEntryFeature(item.paper).score===1 : null
  const {first}=pickFirstAndAlternates(order,2,gate)
  const base=first ? [first,...order.filter(item=>item.paper.id!==first.paper.id)] : order
  return {base:base.map(item=>item.paper),reranked:prioritizePapers(base,conditions).map(item=>item.paper)}
}

const rows=[]
for (const [index,test] of cases.entries()) {
  const baseline=prior.find(item=>item.model===test.model) || test
  const parsed=await post('/api/parse',{text:test.question})
  const profileResult=mergeProfileLLM({valid:parsed.data.ok,data:parsed.data.data},{text:test.question})
  const {task,profile}=profileResult.output
  const conditions=requestedConditions(task)
  const plan=[task.searchQuery,task.supplementalQuery].filter(Boolean)
  const methods=[
    ['baseline',[baseline.primary,baseline.supplemental],false],
    ['structured',plan,true],
  ]
  if (index%2) methods.reverse()
  const outcome={}
  for (const [name,queries,structured] of methods) {
    const {data,seconds}=await post('/api/papers/search-multi',{queries,structured,yearFrom:task.yearFrom})
    const papers=data.papers || []
    const {base,reranked}=rank(papers,task,profile,conditions)
    outcome[name]={queries:data.queries || queries.map(query=>({query})),seconds,status:data.ok?'ok':data.reason,rawRank:hit(papers,test),
      baseRank:hit(base,test),rank:hit(structured?reranked:base,test),candidateCount:papers.length,
      top3:(structured?reranked:base).slice(0,3).map(p=>({...compact(p),conditions:conditionOverview(p,conditions)}))}
  }
  rows.push({model:test.model,group:test.case,parseSource:profileResult.source,parseSeconds:parsed.seconds,...outcome})
  writeFileSync(target,JSON.stringify({capturedAt:new Date().toISOString(),rows},null,2)+'\n')
  console.log(test.model,profileResult.source,plan,JSON.stringify([outcome.baseline.rank,outcome.structured.baseRank,outcome.structured.rank]))
}
