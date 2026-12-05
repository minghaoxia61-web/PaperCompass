import assert from 'node:assert/strict'
import {findPaper,readPaperLookup} from '../server/paperLookup.mjs'
import {mapS2Paper} from '../server/index.mjs'

assert.deepEqual(readPaperLookup('https://arxiv.org/pdf/2112.08679v4.pdf#page=4'),{kind:'arxiv',id:'2112.08679'})
assert.deepEqual(readPaperLookup('https://doi.org/10.1145/3477495.3531937'),{kind:'doi',id:'10.1145/3477495.3531937'})
assert.equal(readPaperLookup('https://example.org/2112.08679'),null)
const title='Are Graph Augmentations Necessary? Simple Graph Contrastive Learning for Recommendation'
const originalFetch=globalThis.fetch
globalThis.fetch=async input=>{
  const url=new URL(input)
  if (url.hostname==='api.semanticscholar.org') return new Response(null,{status:429})
  assert.equal(url.hostname,'api.crossref.org')
  return Response.json({message:{items:[
    {title:['Some unrelated title'],DOI:'10.1234/unrelated'},
    {title:['Are Graph Augmentations Necessary?'],subtitle:['Simple Graph Contrastive Learning for Recommendation'],DOI:'10.1145/3477495.3531937'},
  ]}})
}
try {
  const options={fields:'title',headers:{},mapPaper:mapS2Paper}
  const result=await findPaper(readPaperLookup(title),options)
  assert.ok(result.ok)
  assert.equal(result.paper.title,title)
  assert.equal((await findPaper(readPaperLookup('Some missing title'),options)).ok,false)
} finally {globalThis.fetch=originalFetch}
console.log('PASS exact identifier normalization and split publisher-title fallback')
