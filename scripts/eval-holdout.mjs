import {readFileSync, writeFileSync} from 'node:fs'
import {mergeS2Searches} from '../server/index.mjs'

const base = 'http://localhost:8787'
const cases = JSON.parse(readFileSync(new URL('../eval/data/holdout-cases.json', import.meta.url)))
const snapshot = new URL('../eval/data/holdout-results.json', import.meta.url)
const normalize = title => title.toLowerCase().replace(/[^a-z0-9]/g, '')
const compact = papers => papers.map(({id, title, externalIds, paperUrl, origRank, supRank, querySource}) =>
  ({id, title, externalIds, paperUrl, origRank, supRank, querySource}))

async function request(path, data) {
  const start = performance.now()
  let result
  try {
    const response = await fetch(base + path, {
      method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify(data), signal:AbortSignal.timeout(40000),
    })
    result = await response.json()
  } catch (error) {
    result = {ok:false, reason:error.name}
  }
  return {result, seconds:Number(((performance.now()-start)/1000).toFixed(3))}
}

const rows = []
for (const task of cases) {
  const main = await request('/api/papers/search', {query:task.primary})
  const extra = await request('/api/papers/search', {query:task.supplemental})
  const primary = main.result.papers || []
  const supplemental = extra.result.papers || []
  const combined = mergeS2Searches(primary, supplemental)
  const rank = papers => papers.findIndex(paper => paper.externalIds?.ArXiv === task.arxiv ||
    normalize(paper.title) === normalize(task.title)) + 1 || null

  // Check labeled papers directly so a recall miss does not hide evidence extraction misses.
  const paper = {title:task.title, repo:task.repo, externalIds:{ArXiv:task.arxiv}}
  const evidence = []
  for (const [label, expected] of [[task.dataset, true], [task.negative, false]]) {
    evidence.push({label, expected, ...await request('/api/evidence/condition', {
      paper, condition:{field:'dataset', label, scope:[]},
    })})
  }
  rows.push({model:task.model, primaryStatus:main.result.ok ? 'ok' : main.result.reason,
    supplementalStatus:extra.result.ok ? 'ok' : extra.result.reason,
    primarySeconds:main.seconds, supplementalSeconds:extra.seconds, primaryRank:rank(primary),
    dualRank:rank(combined), primary:compact(primary), supplemental:compact(supplemental),
    mergedTop3:compact(combined.slice(0,3)), evidence})
  writeFileSync(snapshot, JSON.stringify({capturedAt:new Date().toISOString(), rows}, null, 2)+'\n')
  console.log(task.model, rows.at(-1).primaryStatus, rows.at(-1).supplementalStatus,
    rank(primary), rank(combined), JSON.stringify(evidence.map(({label,result}) => [label,result.ok,result.supported])))
}
