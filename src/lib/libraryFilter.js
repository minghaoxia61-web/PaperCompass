export const libraryFilters = {
  all:'全部论文', favorite:'已收藏', note:'有笔记', replication:'有复现记录', read:'已读',
}

function normalize(text) {
  return text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
}

export function filterLibrary(items,query,category,state) {
  const terms=normalize(query.trim()).split(/\s+/).filter(Boolean)
  const favorite=new Set(state.profile.favoriteIds)
  const read=new Set(state.profile.readIds)
  return items.filter(({paper})=>{
    if(category==='favorite' && !favorite.has(paper.id)) return false
    if(category==='read' && !read.has(paper.id)) return false
    if(category==='note' && !state.notes[paper.id]?.trim()) return false
    if(category==='replication' && !state.replications[paper.id]) return false
    const authors=Array.isArray(paper.authors) ? paper.authors.join(' ') : paper.authors || ''
    const searchable=normalize(paper.title+' '+authors)
    return terms.every(term=>searchable.includes(term))
  })
}

export function filterQuerySource(items, source) {
  if (source==='both') return items.filter(({paper})=>!paper.collectedFrom && paper.origRank!=null && paper.supRank!=null)
  const rank = source==='primary' ? 'origRank' : source==='supplemental' ? 'supRank' : null
  if (!rank) return items
  return items.filter(({paper})=>!paper.collectedFrom && paper[rank]!=null).sort((a,b)=>a.paper[rank]-b.paper[rank])
}
