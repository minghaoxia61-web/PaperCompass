function abstractText(index) {
  if (!index) return null
  const words = []
  for (const [word,positions] of Object.entries(index)) {
    for (const position of positions) {
      if (Number.isInteger(position) && position >= 0 && position < 2000) words[position]=word
    }
  }
  return words.join(' ').trim() || null
}

export async function searchOpenAlex(query, yearFrom, limit, mapPaper) {
  const url = new URL('https://api.openalex.org/works')
  url.searchParams.set('search',query)
  url.searchParams.set('per_page',String(limit))
  url.searchParams.set('select','id,doi,title,publication_year,authorships,primary_location,locations,cited_by_count,abstract_inverted_index')
  if (yearFrom) url.searchParams.set('filter','from_publication_date:'+yearFrom+'-01-01')
  try {
    const headers = process.env.OPENALEX_API_KEY ? {Authorization:'Bearer '+process.env.OPENALEX_API_KEY} : {}
    const response = await fetch(url,{headers,signal:AbortSignal.timeout(8500)})
    if (!response.ok) return {ok:false,reason:response.status===429?'rate_limited':'upstream_error_'+response.status}
    const body = await response.json()
    if (!Array.isArray(body.results)) return {ok:false,reason:'upstream_unreachable'}
    const papers = body.results.flatMap((work,index)=>{
      const identifier = work.id?.match(/\/(W\d+)$/)?.[1]
      const DOI = work.doi?.replace(/^https?:\/\/doi\.org\//i,'')
      const ArXiv = work.locations?.map(location=>
        /^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})(?:v\d+)?(?=[.?#/]|$)/i
          .exec(location.landing_page_url || location.pdf_url || '')?.[1]).find(Boolean)
      const paper = mapPaper({paperId:identifier,title:work.title,authors:work.authorships?.map(entry=>({name:entry.author?.display_name})),
        year:work.publication_year,venue:work.primary_location?.source?.display_name,abstract:abstractText(work.abstract_inverted_index),
        citationCount:work.cited_by_count,externalIds:{...(DOI?{DOI}:{}),...(ArXiv?{ArXiv}:{})},
        url:work.primary_location?.landing_page_url || work.id},index+1,{searchQuery:query,yearFrom})
      return paper ? [{...paper,id:'openalex-'+identifier,s2PaperId:null,abstractSource:'OpenAlex'}] : []
    })
    return {ok:true,total:body.meta?.count ?? papers.length,papers}
  } catch (error) {
    return {ok:false,reason:error.name==='TimeoutError'?'search_timeout':'upstream_unreachable'}
  }
}
