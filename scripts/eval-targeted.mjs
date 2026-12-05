// Run with the local API started. The initial field evidence is the saved acceptance snapshot.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {conditionEvidence,requestedConditions} from '../src/lib/experimentChecks.js'
const frozen=JSON.parse(readFileSync(new URL('../eval/data/condition-labels.json',import.meta.url)))
const cases=[
  ['NewsReX','MIND-small','PyTorch','trainCmd',true],
  ['NewsReX','MIND-small','NRMS PyTorch','trainCmd',false],
  ['LISRec','Amazon-Book','','dataset',false],
]
console.log('# 缺项查证对照\n\n起点使用已有摘录，终点查阅运行时的仓库。标注衡量给定来源是否提供对应示例。\n')
console.log('|论文|查证范围|原摘录支持|定向查证支持|预期|耗时（秒）|来源|\n|---|---|---|---|---|---:|---|')
let gained=0,wrong=0,elapsed=0,failed=0
for(const [name,dataset,text,field,expected] of cases) {
  const entry=frozen.find(row=>row.paper===name)
  const paper={title:name,repo:entry.url,autoEvidence:{quotes:entry.quotes,sources:[{url:entry.url}]}}
  const condition=requestedConditions({text,dataset}).find(c=>c.field===field)
  const before=conditionEvidence(paper,[condition])[0].ok
  assert.equal(before,false)
  const start=performance.now()
  const response=await fetch('http://localhost:8787/api/evidence/condition',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paper,condition})})
  const result=await response.json()
  assert.equal(result.ok,true)
  const seconds=(performance.now()-start)/1000
  elapsed+=seconds
  const readable=result.sources.filter(s=>s.status==='已查阅')
  if(!readable.length) failed++
  if(result.supported && expected) gained++
  if(result.supported && !expected) wrong++
  const link=result.url || readable[0]?.url
  console.log('|'+[name,[dataset,text].filter(Boolean).join(' / '),'否',!readable.length?'读取失败':result.supported?'是':'待核对',expected?'有对应示例':'保留待核对',seconds.toFixed(2),link?'[查阅原文]('+link+')':'—'].join('|')+'|')
}
console.log('\n正确补回 '+gained+' 项，错误确认 '+wrong+' 项，无可读来源 '+failed+' 项。三次请求总耗时 '+elapsed.toFixed(2)+' 秒。'+(gained?'本组每补回一项的总查询成本为 '+(elapsed/gained).toFixed(2)+' 秒。':''))

