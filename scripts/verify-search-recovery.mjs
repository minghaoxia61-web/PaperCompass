import assert from 'node:assert/strict'
import {createServer,mergeRankedSearches} from '../server/index.mjs'
import {searchCacheKey} from '../src/lib/online.js'

const realFetch=globalThis.fetch
const server=createServer()
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const endpoint='http://127.0.0.1:'+server.address().port+'/api/papers/search-multi'
try {
  globalThis.fetch=async url=>{
    const query=new URL(url).searchParams.get('query')
    if(query==='failed') throw Error('offline')
    const data=query==='empty' ? [] : [{paperId:'test-id',title:'Archived query result',year:2024}]
    return Response.json({data,total:data.length})
  }
  for(const [queries,ok,source] of [
    [['failed','baseline'],true,'sup'],[['baseline','failed'],true,'orig'],
    [['failed','empty'],false,null],[['empty','empty'],true,null],
  ]) {
    const response=await realFetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({queries})})
    const result=await response.json()
    assert.equal(result.ok,ok)
    assert.equal(result.papers?.[0]?.querySource ?? null,source)
    assert.deepEqual(result.queries.map(q=>q.ok),queries.map(q=>q!=='failed'))
  }
  assert.notEqual(searchCacheKey(['news','MIND'],2024),searchCacheKey(['news','baseline'],2024))
  globalThis.fetch=async input=>{
    const url=new URL(input)
    if (url.hostname==='api.semanticscholar.org') return new Response(null,{status:429})
    assert.equal(url.hostname,'api.openalex.org')
    assert.equal(url.searchParams.get('filter'),'from_publication_date:2020-01-01')
    return Response.json({results:[{id:'https://openalex.org/W123',title:'OpenAlex paper',
      doi:'https://doi.org/10.1234/test',publication_year:2020,
      abstract_inverted_index:{Yelp2018:[2],We:[0],evaluate:[1]}}]})
  }
  const structured=await realFetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({queries:['graph recommendation','graph learning Yelp2018'],yearFrom:2020,structured:true})})
    .then(response=>response.json())
  assert.equal(structured.papers.length,1)
  assert.equal(structured.papers[0].querySource,'both')
  assert.equal(structured.papers[0].origRank,1)
  assert.equal(structured.papers[0].supRank,1)
  assert.equal(structured.papers[0].abstract,'We evaluate Yelp2018')
  assert.deepEqual(structured.queries[0].attempts.map(item=>[item.provider,item.ok]),
    [['Semantic Scholar',false],['OpenAlex',true]])
  assert.equal(structured.queries[1].provider,'OpenAlex')
  const paper=(id,extra={})=>({id,title:id,...extra})
  const orig=[paper('main lead'),paper('target A',{externalIds:{DOI:'10.1234/Same'}})]
  const sup=[paper('supp lead'),paper('target B',{abstract:'More complete record',
    externalIds:{DOI:'10.1234/same',ArXiv:'2001.01234v2'}})]
  const fused=mergeRankedSearches(orig,sup)
  assert.equal(fused.length,3)
  assert.deepEqual(fused.map(row=>row.id),['target A','main lead','supp lead'])
  assert.equal(fused[0].externalIds.ArXiv,'2001.01234v2')
  assert.equal(fused[0].abstract,'More complete record')
  const tail=mergeRankedSearches(Array.from({length:20},(_,i)=>paper('result '+i)),[])
  assert.ok(tail[10].relevanceScore>tail[19].relevanceScore)
  console.log('PASS partial success in either direction, failures, empty results and cache isolation')
} finally {
  globalThis.fetch=realFetch
  await new Promise(resolve=>server.close(resolve))
}
