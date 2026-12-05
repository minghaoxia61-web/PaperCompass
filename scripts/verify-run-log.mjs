import assert from 'node:assert/strict'
import {parseRunLog,compareRun} from '../src/lib/runLog.js'
import {examplePapers,publishedRows} from '../src/lib/experimentSamples.js'

// The epoch and three metric values are from the authors' published LightGCN run:
// https://github.com/gusye1234/LightGCN-PyTorch#an-example-to-run-a-3-layer-lightgcn
const excerpt="EPOCH[5/1000]\n[TEST]\n{'precision': array([0.03315359]), 'recall': array([0.10711388]), 'ndcg': array([0.08940792])}"
const command='python main.py --dataset="gowalla" --topks="[20]"'
const cases=[
  [excerpt,command,[['PRECISION@20','0.03315359','5'],['RECALL@20','0.10711388','5'],['NDCG@20','0.08940792','5']]],
  ['Epoch 5 ndcg=0.1547','',[['NDCG','0.1547','5']]],
  ['Epoch 2 NDCG@20=0.12\nBest Iter=[2] ndcg=[0.12]\nFinal epoch 8 NDCG@20=0.11',command,[['NDCG@20','0.12','2'],['NDCG@20','0.12','2'],['NDCG@20','0.11','8']]],
  ['Final Recall@20=0.1547','',[['RECALL@20','0.1547','']]],
  ['ndcg=array([0.123, 0.154])','python main.py --topks="[10,20]"',[['NDCG@10','0.123',''],['NDCG@20','0.154','']]],
]
let extracted=0
for(const [text,cmd,expected] of cases) {
  const rows=parseRunLog(text,cmd)
  assert.deepEqual(rows.map(r=>[r.metric,r.value,r.epoch]),expected)
  for(const r of rows) assert.equal(r.raw,text.split('\n')[r.line-1])
  extracted+=rows.length
}
assert.deepEqual(parseRunLog(cases[2][0],command).map(r=>r.stage),['轮次记录','最佳','最终'])
assert.equal(parseRunLog('Final results\nNDCG@20=0.1')[0].stage,'最终')
assert.equal(parseRunLog('ndcg=19.0%').length,0)
assert.equal(parseRunLog('ndcg=0.1 ± 0.02').length,0)
assert.equal(parseRunLog('ndcg=[0.12,0.16]',command)[0].needsCutoff,true)
const ref=publishedRows(examplePapers[0])[0]
const actual={...ref,...parseRunLog('Test NDCG@20=0.1547')[0]}
assert.equal(compareRun(ref,actual).delta,-0.0008)
const incompatible=[{metric:'Recall@20'},{needsCutoff:true},{dataset:'Yelp2018'},{version:'其他版本'},
  {split:''},{protocol:'采样评估'},{phase:'validation'},{value:'15.47'}]
for(const patch of incompatible) assert.equal(compareRun(ref,{...actual,...patch}).delta,null)
console.log('日志指标值 '+extracted+'/'+extracted+' 正确；不可比较样例 '+incompatible.length+' 个，错误显示差值 0 次。')

