import assert from 'node:assert/strict'
import {requestedConditions,conditionEvidence,compareConditions,prioritizePapers,comparisonRows,conditionOverview} from '../src/lib/experimentChecks.js'
import {publishedRows,examplePapers} from '../src/lib/experimentSamples.js'
import {classifyExperimentRows,readExperimentTable} from '../src/lib/readExperimentTable.js'
import {targetedLookup} from '../server/targeted.mjs'

const source = 'https://example.org/readme'
const task = {dataset:'Amazon-Book',text:'目标 NDCG@10，使用 PyTorch'}
const conditions = requestedConditions(task)
assert.equal(conditions.length,3)
const paper = {autoEvidence:{sources:[{url:source}],quotes:[
  {field:'dataset',quote:'Amazon Beauty and Toys'}, {field:'evalMetric',quote:'NDCG@100'},
  {field:'trainCmd',quote:'train --framework=pytorch --topks=[10]'}]}}
assert.deepEqual(conditionEvidence(paper,conditions).map(x=>x.ok),[false,false,false])
const manual = {...paper,evidenceSource:'human',reproEntry:{status:'已核对运行说明',url:source,note:'数据集：Amazon-Book｜评估指标：NDCG@10'}}
assert.deepEqual(conditionEvidence(manual,conditions).map(x=>x.ok),[true,true,false])
const [a,,b] = examplePapers.flatMap(publishedRows)
assert.match(compareConditions(a,b),/一致/)
assert.match(compareConditions(a,{...b,version:'其他版本'}),/条件不同 · 数据版本/)
assert.match(compareConditions(a,{...b,protocol:''}),/待核对 · 评测方式/)
const rows=readExperimentTable('|Dataset|Model|NDCG@10|Recall@20|\n|---|---|---|---|\n|MovieLens|MF|0.417|0.236|')
assert.equal(rows.length,2)
assert.equal(rows[1].metric,'RECALL@20')
assert.throws(()=>readExperimentTable('|Dataset|NDCG@10|\n||0.417|'))
assert.throws(()=>readExperimentTable('\n|Dataset|NDCG@10|\n|---|---|\n\n|MIND|0.42 ± 0.01|'),/第 5 行的 NDCG@10/)
assert.throws(()=>readExperimentTable('|Dataset|NDCG@10|\n|MIND|0.42|extra|'),/第 2 行有 3 列/)
const entry={...rows[0],url:source,location:'Table 1 · MF'}
assert.deepEqual(classifyExperimentRows([entry,entry,{...entry,protocol:'sampled'},{...entry,value:'0.418'}],[entry])
  .map(item=>item.status),['已登记','已登记','待导入','待导入'])
assert.deepEqual(classifyExperimentRows([entry,entry,{...entry,url:source+'/other'}],[])
  .map(item=>item.status),['待导入','表内重复','待导入'])
console.log('PASS condition evidence, dataset version, missing protocol and table import')

const variants = readExperimentTable('|Dataset|Model|random_seed|消融设置|NDCG@10|\n|MIND|MF|0|full|0.42|\n|MIND|MF|1|full|0.42|\n|MIND|MF|0|no bias|0.42|')
assert.deepEqual(classifyExperimentRows([...variants,variants[0]],[]).map(item=>item.status),
  ['待导入','待导入','待导入','表内重复'])
assert.match(compareConditions(variants[0],variants[1]),/条件不同 · 随机种子/)
assert.match(compareConditions(variants[0],variants[2]),/条件不同 · 消融设置/)
assert.equal(comparisonRows(variants[0],{...variants[1],seed:''}).find(r=>r.key==='seed').status,'待核对')


const priorities=requestedConditions({dataset:'MIND-small',text:'必须用 MIND-small，最好用 PyTorch'})
assert.deepEqual(priorities.map(c=>c.required),[true,false])
const datasetPaper={id:'data',autoEvidence:{sources:[{url:source}],quotes:[{field:'dataset',quote:'MIND-small'}]}}
const frameworkPaper={id:'framework',autoEvidence:{sources:[{url:source}],quotes:[{field:'trainCmd',quote:'PyTorch on MIND-small'}]}}
const ranked=[{paper:frameworkPaper},{paper:datasetPaper}]
assert.equal(prioritizePapers(ranked,priorities)[0].paper.id,'data')
assert.equal(prioritizePapers(ranked,priorities.map(c=>({...c,required:!c.required})))[0].paper.id,'framework')
assert.equal(requestedConditions({officialCodeOnly:false,conditionPriorities:{official:false}})[0].required,false)
assert.deepEqual(comparisonRows(a,{...a,protocol:''}).find(r=>r.key==='protocol'),
  {key:'protocol',label:'评测方式',left:a.protocol,right:'',status:'待核对'})
console.log('PASS required/preferred order and side-by-side missing field')
const noHint={paper:{id:'no-hint'},score:90}
const hinted={paper:{id:'hint',abstract:'We evaluate on MIND-small'},score:89}
assert.equal(conditionOverview(hinted.paper,[priorities[0]])[0].mentioned,true)
assert.equal(conditionOverview(hinted.paper,[priorities[0]])[0].ok,false)
assert.equal(prioritizePapers([noHint,hinted],[priorities[0]])[0],noHint)
assert.equal(prioritizePapers([noHint,{...hinted,score:90}],[priorities[0]])[0].paper.id,'hint')

const html='<main class="ltx_document"><section id="related"><h2>Related Work</h2><p>We use OnlyRelated in earlier studies.</p></section>'+
  '<section id="experiments"><h2>Experiments</h2><p>We do not use WrongData.</p>'+
  '<figure id="data"><figcaption>Table 1. Statistics of the datasets</figcaption><table><tr><td>RightData</td><td>30</td></tr></table></figure></section></main>'
const fixture={title:'Example',repo:'',externalIds:{ArXiv:'2112.08679'}}
const read=async url=>{if(url.includes('/html/')) return html; throw Error('missing')}
for (const [label,scope,expected] of [['RightData',[],true],['RightData',['SpecificModel'],false],['WrongData',[],false],['OnlyRelated',[],false]]) {
  const result=await targetedLookup({paper:fixture,condition:{label,scope,field:'dataset'}},read,async()=>({}))
  assert.equal(result.supported,expected)
  if (expected) {
    assert.equal(result.kind,'paper')
    assert.equal(result.url,'https://arxiv.org/html/2112.08679#data')
  }
}
console.log('PASS正文定位、实验表格、模型限定与否定语句')
