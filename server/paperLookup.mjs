import {parse} from 'parse5'

const arxivPattern = '(?:\\d{4}\\.\\d{4,5}|[a-z][a-z.\\-]*/\\d{7})(?:v\\d+)?'
const arxivId = new RegExp('^'+arxivPattern+'$', 'i')
const arxivLink = new RegExp('^https?://(?:www\\.)?arxiv\\.org/(?:abs|pdf|html)/('+arxivPattern+')(?:\\.pdf)?(?:[?#].*)?$', 'i')
const titleKey = title => title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const crossrefTitle = work => [work?.title?.[0], work?.subtitle?.[0]].filter(Boolean).join(' ')

export function readPaperLookup(input) {
  if (typeof input !== 'string') return null
  const text = input.trim()
  if (text.length < 2 || text.length > 350 || /[\r\n]/.test(text)) return null
  const arxiv = text.match(arxivLink)?.[1] || text.replace(/^arxiv:\s*/i,'')
  if (arxivId.test(arxiv)) return {kind:'arxiv', id:arxiv.replace(/v\d+$/i,'')}
  const doi = text.replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '')
  if (/^10\.\d{4,9}\/\S+$/i.test(doi)) return {kind:'doi', id:doi}
  if (/^https?:|^(?:doi|arxiv):/i.test(text) || !titleKey(text)) return null
  return {kind:'title', id:text}
}

export function* elements(node) {
  if (node.tagName) yield node
  for (const child of node.childNodes || []) yield* elements(child)
}

const pathId = id => id.split('/').map(encodeURIComponent).join('/')

export async function findPaper(input, {fields, headers, mapPaper}) {
  const {kind,id} = input
  const url = new URL('https://api.semanticscholar.org/graph/v1/paper/')
  url.pathname += kind==='title' ? 'search/match' : encodeURIComponent((kind==='doi' ? 'DOI:' : 'ARXIV:')+id)
  url.searchParams.set('fields',fields)
  let unavailable = false
  try {
    const response = await fetch(url, {headers, signal:AbortSignal.timeout(7000)})
    if (response.ok) {
      const body = await response.json()
      const item = kind==='title' ? body.data?.find(item => item.title && titleKey(item.title)===titleKey(id)) : body
      const paper = mapPaper(item,1)
      if (paper) return {ok:true, paper, source:'Semantic Scholar'}
    } else unavailable = response.status !== 404
  } catch { unavailable = true }

  try {
    if (kind==='arxiv' || /^10\.48550\/arxiv\./i.test(id)) {
      const identifier = id.replace(/^10\.48550\/arxiv\./i,'')
      if (!arxivId.test(identifier)) return {ok:false, reason:'not_found'}
      const response = await fetch('https://arxiv.org/abs/'+pathId(identifier), {signal:AbortSignal.timeout(7000)})
      if (!response.ok) return {ok:false, reason:response.status===404 ? 'not_found' : 'upstream_unreachable'}
      const metadata = [...elements(parse(await response.text()))].filter(node => node.tagName==='meta')
      const meta = name => metadata.filter(node => node.attrs.some(attr => attr.name==='name' && attr.value===name))
        .map(node => node.attrs.find(attr => attr.name==='content')?.value).filter(Boolean)
      const title = meta('citation_title')[0]
      const doi = meta('citation_doi')[0]
      const paper = mapPaper({paperId:'arxiv-'+identifier,title,authors:meta('citation_author').map(name=>({name})),
        year:Number(meta('citation_date')[0]?.slice(0,4)) || null,externalIds:{ArXiv:identifier,...(doi ? {DOI:doi} : {})}},1)
      if (paper) return {ok:true,paper:{...paper,abstractSource:'arXiv'},source:'arXiv'}
    } else {
      const crossref = new URL('https://api.crossref.org/works'+(kind==='doi' ? '/'+pathId(id) : ''))
      if (kind==='title') {
        crossref.searchParams.set('query.title',id.split(/(?<=[?:])\s+/)[0])
        crossref.searchParams.set('rows','12')
      }
      const response = await fetch(crossref, {signal:AbortSignal.timeout(7000)})
      if (response.ok) {
        const {message} = await response.json()
        const work = kind==='doi' ? message : message.items?.find(item => titleKey(crossrefTitle(item))===titleKey(id))
        if (work?.DOI && work.title?.[0]) {
          const paper = mapPaper({paperId:'doi-'+work.DOI.toLowerCase(),title:crossrefTitle(work),
            year:work.issued?.['date-parts']?.[0]?.[0],venue:work['container-title']?.[0],
            externalIds:{DOI:work.DOI},authors:work.author?.map(a=>({name:a.name || [a.given,a.family].filter(Boolean).join(' ')})),
            publicationTypes:work.type==='journal-article' ? ['JournalArticle'] : work.type==='proceedings-article' ? ['Conference'] : []},1)
          return {ok:true,paper:{...paper,abstractSource:'Crossref'},source:'Crossref'}
        }
      } else unavailable ||= response.status !== 404
    }
  } catch { unavailable = true }
  return {ok:false,reason:unavailable ? 'upstream_unreachable' : 'not_found'}
}
