const singleLine = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g,' ').trim()

function knownAuthors(paper) {
  const list = Array.isArray(paper.authors) ? paper.authors : String(paper.authors || '').split(',')
  return list.map(a=>singleLine(typeof a==='string' ? a : a?.name))
    .filter(name=>name && !/^et\s+al\b/i.test(name))
}

function paperUrl(paper) {
  try {
    const url = new URL(paper.paperUrl)
    return ['http:','https:'].includes(url.protocol) ? url : null
  } catch { return null }
}

function recordType(paper) {
  const types=paper.publicationTypes || []
  if(types.includes('JournalArticle')) return 'JOUR'
  if(types.includes('Conference')) return 'CONF'
  if(/\b(?:conference|proceedings|SIGIR|ICDM|RecSys|ECIR|UAI)\b/i.test(paper.venue || '')) return 'CONF'
  return 'GEN'
}

function doiFor(paper,url) {
  let doi=paper.externalIds?.DOI || paper.doi
  if(!doi && url && /^(?:dx\.)?doi\.org$/i.test(url.hostname)) {
    doi=url.pathname.slice(1)
    try { doi=decodeURIComponent(doi) } catch { /* Keep original encoding. */ }
  }
  return /^10\.\d{4,9}\/\S+$/i.test(doi || '') ? doi : ''
}

export function formatRis(papers) {
  let missingAuthors=0
  const records=papers.map(paper=>{
    const lines=[]
    function field(tag,value) {
      const text=singleLine(value)
      if(text) lines.push(tag+'  - '+text)
    }
    field('TY',recordType(paper))
    field('TI',paper.title)
    const authors=knownAuthors(paper)
    for(const name of authors) field('AU',name)
    if(!authors.length) missingAuthors++
    if(/^\d{4}$/.test(String(paper.year))) field('PY',paper.year)
    if(paper.venue!=='未标注') field('T2',paper.venue)
    const url=paperUrl(paper)
    field('DO',doiFor(paper,url))
    field('UR',url?.href)
    lines.push('ER  -')
    return lines.join('\r\n')
  })
  return {text:records.length ? records.join('\r\n\r\n')+'\r\n' : '',missingAuthors}
}

const texReplacements = {
  '\\':'\\textbackslash{}', '{':'\\textbraceleft{}', '}':'\\textbraceright{}', '&':'\\&', '%':'\\%', '$':'\\$',
  '#':'\\#', '_':'\\_', '~':'\\textasciitilde{}', '^':'\\textasciicircum{}',
}
function tex(value) {
  return singleLine(value).replace(/[\\{}&%$#_~^]/g,c=>texReplacements[c])
}

// A paper's stored ID resolves ties without depending on the currently visible subset.
export function citationKeys(papers) {
  const keys=new Map()
  const taken=new Set()
  const ascii=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]/gi,'').toLowerCase()
  for(const paper of [...papers].sort((a,b)=>String(a.id).localeCompare(String(b.id)))) {
    const name=knownAuthors(paper)[0] || ''
    const surname=name.includes(',') ? name.split(',')[0] : name.split(/\s+/).at(-1)
    const prefix=ascii(surname).slice(0,20) || 'paper'
    const year=/^\d{4}$/.test(String(paper.year)) ? paper.year : ''
    const title=ascii(singleLine(paper.title).split(/[\s:：]+/)[0]).slice(0,16)
    let hash=2166136261
    for(const ch of String(paper.id)) hash=Math.imul(hash ^ ch.codePointAt(0),16777619)
    const base=prefix+year+title+'-'+(hash>>>0).toString(36)
    let key=base
    for(let n=2;taken.has(key);n++) key=base+'-'+n
    taken.add(key)
    keys.set(paper.id,key)
  }
  return keys
}

export function formatBibtex(papers,keys=citationKeys(papers)) {
  let missingAuthors=0
  const entries=papers.map(paper=>{
    const type={CONF:'inproceedings',JOUR:'article',GEN:'misc'}[recordType(paper)]
    const fields=[]
    function field(name,value) {
      if(value) fields.push('  '+name+' = {'+value+'}')
    }
    field('title','{'+tex(paper.title)+'}')
    const authors=knownAuthors(paper)
    if(!authors.length) missingAuthors++
    const names=authors.map(a=>/\sand\s/i.test(a) ? '{'+tex(a)+'}' : tex(a))
    if(names.length && /\bet\s+al\b/i.test(String(paper.authors))) names.push('others')
    field('author',names.join(' and '))
    if(/^\d{4}$/.test(String(paper.year))) field('year',String(paper.year))
    if(paper.venue!=='未标注') field({article:'journal',inproceedings:'booktitle',misc:'howpublished'}[type],tex(paper.venue))
    const url=paperUrl(paper)
    const verbatim=s=>s.replace(/[{}\\]/g,c=>encodeURIComponent(c))
    field('doi',verbatim(doiFor(paper,url)))
    field('url',url && verbatim(url.href))
    return '@'+type+'{'+keys.get(paper.id)+',\n'+fields.join(',\n')+'\n}'
  })
  return {text:entries.length ? entries.join('\n\n')+'\n' : '',missingAuthors}
}

export function downloadBibliography(papers,name,format='ris',keys) {
  const bib=format==='bib'
  const {text,missingAuthors}=bib ? formatBibtex(papers,keys) : formatRis(papers)
  const type=bib ? 'application/x-bibtex' : 'application/x-research-info-systems'
  const url=URL.createObjectURL(new Blob([text],{type:type+';charset=utf-8'}))
  const anchor=document.createElement('a')
  anchor.href=url
  anchor.download='文献台 - '+singleLine(name).replace(/[<>:"/\\|?*]/g,' ').slice(0,70)+' - '+papers.length+'篇.'+(bib?'bib':'ris')
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
  return missingAuthors
}
