const methods = [
  [/图对比|图上的对比|graph contrastive|graph cl/i,'graph contrastive learning'],
  [/自监督|self[- ]supervised/i,'self-supervised learning'],
  [/图卷积|graph convolution|graph neural/i,'graph convolutional networks'],
  [/协同过滤|collaborative filtering/i,'collaborative filtering'],
  [/新闻推荐|news recommend/i,'news recommendation'],
  [/会话推荐|session[- ]based/i,'session-based recommendation'],
  [/序列推荐|sequential recommend/i,'sequential recommendation'],
  [/知识图谱|knowledge graph/i,'knowledge graph recommendation'],
  [/点击率|click[- ]through rate/i,'click-through rate prediction'],
  [/多模态|multimodal/i,'multimodal recommendation'],
  [/矩阵分解|matrix factorization/i,'matrix factorization'],
]
const detail = /\b(?:pytorch|tensorflow|jax|baseline|official code|ndcg\s*@\s*\d+|recall\s*@\s*\d+|(?:hr|precision|hit)\s*@\s*\d+|auc|mrr)\b/gi
const readable = value => (value || '').replace(/\s+/g,' ').trim().slice(0,200)
const key = value => readable(value).toLowerCase().replace(/[^a-z0-9\p{L}]+/gu,' ')
const escape = value => value.replace(/[\\^$.*+?()[\]{}|]/g,'\\$&')

export function buildSearchPlan({text='', primary, secondary, dataset}) {
  const identified=methods.filter(([pattern])=>pattern.test(text)).map(([,label])=>label)
  const topic=readable(primary || identified.slice(0,2).join(' '))
  if (!topic) return {primary:null,secondary:null}
  const datasetPattern=dataset && new RegExp('(?<![\\w-])'+escape(dataset)+'(?![\\w-])','gi')
  const topicQuery=readable((datasetPattern ? topic.replace(datasetPattern,' ') : topic).replace(detail,' ')) || topic
  const focus=readable(secondary)
  const method=identified[0]
  const technical = dataset && (method || topicQuery)
    ? readable((method && !key(topicQuery).includes(key(method)) ? method+' recommendation' : topicQuery)+' '+dataset)
    : null
  const target=[focus,technical].filter(Boolean).filter(q=>key(q)!==key(topicQuery))
    .find(q=>!dataset || new RegExp('(?<![\\w-])'+escape(dataset)+'(?![\\w-])','i').test(q)) || technical
  return {primary:topicQuery,secondary:target && key(target)!==key(topicQuery) ? target : null}
}
