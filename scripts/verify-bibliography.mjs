import assert from 'node:assert/strict'
import {mapS2Paper} from '../server/index.mjs'
import {citationKeys,formatBibtex,formatRis} from '../src/lib/bibliography.js'

const names=Array.from({length:11},(_,i)=>({name:'作者 '+(i+1)}))
const paper=mapS2Paper({paperId:'x',title:'An example',authors:names,externalIds:{DOI:'10.1234/x'},
  year:2024,publicationTypes:['Conference'],venue:'Example proceedings'},1)
const legacy={title:'换行\nER  - 注入',authors:'张三, 李四, et al.',paperUrl:'https://doi.org/10.1234%2Fold'}
const {text,missingAuthors}=formatRis([paper,legacy,{title:'Archived title',venue:'未标注'}])
assert.equal(missingAuthors,1)
const records=text.trimEnd().split('\r\n\r\n')
assert.equal(records.length,3)
assert.equal(records[0].split('\r\n').filter(s=>s.startsWith('AU  - ')).length,11)
assert.ok(records[0].startsWith('TY  - CONF'))
assert.ok(records[0].includes('DO  - 10.1234/x'))
assert.ok(records[1].includes('TI  - 换行 ER  - 注入'))
assert.ok(records[1].includes('DO  - 10.1234/old'))
assert.ok(!text.includes('AU  - et al.') && !text.includes('未标注'))
assert.equal(formatRis([]).text,'')
console.log('PASS ordered RIS records, full authors, legacy strings, DOI links, empty metadata and embedded newlines')

const sibling={...paper,id:'second',title:'An example & 5%_{study'}
const keys=citationKeys([paper,sibling])
assert.notEqual(keys.get(paper.id),keys.get(sibling.id))
assert.deepEqual(keys,citationKeys([sibling,paper]))
assert.equal(keys.get(sibling.id),citationKeys([sibling]).get(sibling.id))
const bib=formatBibtex([sibling,paper],keys).text
assert.ok(bib.startsWith('@inproceedings{'+keys.get(sibling.id)+','))
assert.ok(bib.includes('booktitle = {Example proceedings}'))
assert.ok(bib.includes('doi = {10.1234/x}'))
assert.ok(bib.includes('\\& 5\\%\\_\\textbraceleft{}study'))
assert.ok(bib.includes(' and 作者 11'))
const old=formatBibtex([{...legacy,id:'legacy'},{id:'unknown',title:'中文标题'}])
assert.ok(old.text.includes('author = {张三 and 李四 and others}'))
assert.equal(old.missingAuthors,1)
assert.ok(old.text.includes('@misc{'))
console.log('PASS stable citation keys, BibTeX field mapping, TeX escapes and partial metadata')
