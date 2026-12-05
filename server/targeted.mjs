import {inspectArxivExperiments} from './arxivEvidence.mjs'

const contains = (text, term) => {
  const escaped = term.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  return new RegExp('(?:^|[^a-z0-9])'+escaped+'(?![a-z0-9])','i').test(text)
}

export function inspectSource(text, condition, kind='readme') {
  const lines=text.split(/\r?\n/)
  let clue=null
  for(let i=0;i<lines.length;i++) {
    const line=lines[i].trim()
    if(!contains(line,condition.label)) continue
    const previous=(lines[i-1] || '').trim()
    const caption=kind==='readme' && /^#\s/.test(previous) ? previous : ''
    const quote=[caption,line].filter(Boolean).join('\n')
    const negative=/\b(?:not|without|unsupported|unavailable|todo|planned|future|hypothetical|instead of|rather than)\b|不支持/i.test(quote)
    const frameworkCommand=/^(?:\$\s*)?(?:uv run |poetry run |torchrun |python3? |bash )/i.test(line) &&
      (/\b(?:train|main|run|eval|framework)\b/i.test(line) || /torchrun/i.test(line))
    const explicitFramework = new RegExp('(?:--(?:framework|backend)(?:=|\\s+)|(?:framework|backend)=)'+condition.label+'(?:\\s|$)','i').test(line)
    const datasetEvidence=/\b(?:train(?:ed|ing)?|evaluat(?:e|ed|ion)|experiment(?:s|ed)?|benchmark(?:ed)?|utilize|used?|dataset\s*[=:])\b/i.test(line) ||
      /^\s*(?:[-\w]*dataset)\s*[:=]/i.test(line)
    const valid = condition.field==='trainCmd'
      ? (frameworkCommand && explicitFramework || kind==='config' && /^(framework|backend)\s*:/i.test(line))
      : datasetEvidence
    const scoped=(condition.scope || []).every(term=>contains(quote,term))
    if(valid && !negative && scoped) return {supported:true,quote,line:i+1}
    if(!clue && valid) clue={supported:false,quote,line:i+1}
  }
  return clue
}

export async function targetedLookup(body, read, discover) {
  const {paper,condition}=body || {}
  if (!paper?.title || !['dataset','trainCmd'].includes(condition?.field) ||
      !/^[\p{L}\d][\p{L}\d ._-]{0,79}$/u.test(condition?.label || '') ||
      !Array.isArray(condition.scope) || condition.scope.length>6 ||
      condition.scope.some(x=>typeof x!=='string' || !x.trim() || x.length>80)) throw Error('invalid_condition')
  let repo=paper.repo
  if(condition.field==='trainCmd' && !/^(pytorch|jax|tensorflow)$/i.test(condition.label)) throw Error('invalid_framework')
  const sources=[]
  const arxiv=paper.externalIds?.ArXiv || /^https:\/\/arxiv.org\/(?:abs|html|pdf)\/(\d{4}\.\d{4,5}(?:v\d+)?)/.exec(paper.paperUrl || '')?.[1]
  const canReadPaper=/^\d{4}\.\d{4,5}(v\d+)?$/.test(arxiv || '') && condition.field==='dataset'
  if (canReadPaper) {
    const url='https://arxiv.org/html/'+arxiv
    const source={url,status:'已查阅',kind:'paper'}
    sources.push(source)
    try {
      const html=await read(url,7500,1500000)
      if (!/ltx_(?:document|section)/.test(html)) throw Error('no_article')
      const evidence=inspectArxivExperiments(html,condition,contains)
      if (evidence) {
        return {supported:true,kind:'paper',location:evidence.location,quote:evidence.quote,
          url:evidence.anchor ? url+'#'+encodeURIComponent(evidence.anchor) : url,sources}
      }
    } catch {source.status='读取失败'}
  }
  if (!repo) {
    const found=await discover(paper)
    repo=found.relation==='official' ? found.officialCode?.url : null
  }
  const match=/^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/?$/i.exec(repo || '')
  let clue
  async function inspect(url,load,kind) {
    const evidenceKind=kind==='abstract' ? 'paper' : condition.field==='trainCmd' ? 'run' : 'repository'
    const source={url,status:'已查阅',kind:evidenceKind}
    sources.push(source)
    try {
      const {text,link}=await load()
      source.url=link
      const result=inspectSource(text,condition,kind)
      if(!result) return
      const record={...result,kind:evidenceKind,location:kind==='abstract'?'摘要':'第 '+result.line+' 行',
        url:link+(kind==='abstract'?'':'?plain=1#L'+result.line)}
      if(record.supported) return record
      clue ||= record
    } catch { source.status='读取失败' }
  }
  if(match) {
    const base='https://api.github.com/repos/'+match[1]
    const paths=['readme','contents/configs/config.yaml','contents/config.yaml']
    for(const path of paths) {
      const link='https://github.com/'+match[1]
      const result=await inspect(path==='readme'?link:base+'/'+path,async()=>{
        const file=JSON.parse(await read(base+'/'+path,6500,240000))
        if(file.encoding!=='base64' || !file.content || !file.html_url?.startsWith(link+'/blob/')) throw Error('unreadable')
        return {text:Buffer.from(file.content,'base64').toString('utf8'),link:file.html_url}
      },path==='readme'?'readme':'config')
      if(result) return {...result,sources}
    }
  }
  if(canReadPaper) {
    const url='https://arxiv.org/abs/'+arxiv
    const result=await inspect(url,async()=>{
      const html=await read(url,7000,90000)
      const abstract=/<blockquote[^>]*class="abstract[^"]*"[^>]*>([\s\S]*?)<\/blockquote>/i.exec(html)?.[1]
      if(!abstract) throw Error('no_abstract')
      return {text:abstract.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').split(/(?<=[.!?])\s+/).join('\n'),link:url}
    },'abstract')
    if(result) return {...result,sources}
  }
  return {...clue,supported:false,sources}
}
