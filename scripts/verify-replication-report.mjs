import assert from 'node:assert/strict'
import {replicationReport,reportFilename} from '../src/lib/replicationReport.js'

const sample={metric:'NDCG@20',dataset:'Gowalla',version:'1',split:'固定划分',protocol:'全部未交互物品',
  phase:'test',epoch:'3',line:2,raw:'test NDCG@20=0.14',value:'0.14',command:'python train.py'}
const record={title:'A/B: Study',paperUrl:'https://example.org/paper',runs:[sample,
  {...sample,value:'0.16',raw:'test NDCG@20=0.16'}, {...sample,metric:'Recall@20'}]}
const report=replicationReport(record,0,1)
assert.ok(report.includes('0.16 − 0.14 = 0.02'))
assert.ok(report.includes('日志第 2 行'))
assert.ok(report.includes('https://example.org/paper'))
assert.ok(report.includes('## 第 3 次运行'))
assert.ok(replicationReport(record,0,2).includes('暂不计算差值。指标及截断值 · 不同'))
assert.equal(reportFilename(record.title),'复现记录 - A B Study.md')
assert.match(replicationReport({title:'旧记录',notes:'old note'}),/old note/)
assert.ok(replicationReport({title:'旧日志',logImport:{selection:sample}}).includes(sample.raw))
console.log('PASS report sources, selected comparison, incompatible metrics, filenames and legacy records')
