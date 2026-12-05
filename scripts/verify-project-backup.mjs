import assert from 'node:assert/strict'
import {serializeProject,readProjectBackup,restoredProject} from '../src/lib/projectBackup.js'

const paper={id:'paper-1',title:'Test paper',topics:[],experimentRows:[{value:'0.41'}],
  conditionLookups:{dataset:{supported:true,quote:'dataset example'}}}
const project={id:'source',name:'实验课题',savedAt:1,task:{goalType:'reproduce'},
  profile:{interests:[],favoriteIds:['paper-1'],readIds:[]},feedbackEvents:[],
  source:'online',sessionPapers:[paper],notes:{'paper-1':'阅读笔记'},
  replications:{'paper-1':{runs:[{metric:'NDCG@20',value:'0.40'}]}}}
const restored=readProjectBackup(serializeProject(project,[]))
assert.deepEqual(restored,project)
assert.equal(restoredProject(restored,[project],'copy').name,'实验课题（恢复 1）')
assert.equal(restored.id,'source')
assert.deepEqual(readProjectBackup(serializeProject({...project,source:'local',sessionPapers:null},[paper])).sessionPapers,[paper])
const data=JSON.parse(serializeProject(project,[]))
assert.throws(()=>readProjectBackup(JSON.stringify({...data,version:99})),/版本/)
data.project.notes={}
assert.throws(()=>readProjectBackup(JSON.stringify(data)),/完整性/)
console.log('PASS online evidence, offline papers, notes, runs, conflict handling, version and integrity checks')
