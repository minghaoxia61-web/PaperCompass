const full = '全部未交互物品'
const ngcf = 'NGCF 作者发布的固定划分'
const papers = [
  { title:'LightGCN: Simplifying and Powering Graph Convolution Network for Recommendation', short:'LightGCN', url:'https://arxiv.org/html/2002.02126#S4.T3', location:'表 3 · 三层 LightGCN',
    training:{trainingEpochs:'约 1000（论文典型收敛轮数）',batchSize:'1024（论文默认）',
      earlyStopping:'沿用 NGCF 的验证和早停策略', trainingUrl:'https://arxiv.org/html/2002.02126#S4.SS1.SSS2'}, rows:[
    ['Gowalla','NGCF 版',ngcf,full,'NDCG@20','0.1555'],
    ['Yelp2018','移除冷启动物品的修订版','作者修订划分',full,'NDCG@20','0.0525']] },
  { title:'Neural Graph Collaborative Filtering', short:'NGCF', url:'https://arxiv.org/html/1905.08108#S4.T2', location:'表 2 · NGCF-3', rows:[
    ['Gowalla','NGCF 版',ngcf,full,'NDCG@20','0.1327'],
    ['Amazon-Book','NGCF 版',ngcf,full,'NDCG@20','0.0261']] },
  { title:'Neural Collaborative Filtering', short:'NeuMF', url:'https://arxiv.org/html/1708.05031#S4.T2', location:'表 2 · 8 因子', rows:[
    ['MovieLens','1M','按时间留一','99 个负例与 1 个正例','NDCG@10','0.403','预训练'],
    ['MovieLens','1M','按时间留一','99 个负例与 1 个正例','NDCG@10','0.410','无预训练']] },
]
export const examplePapers = papers.map((p,i) => ({ id:'sample-'+i,title:p.title }))
export function publishedRows(paper) {
  const source = papers.find(p => p.title.toLowerCase() === paper.title.trim().toLowerCase())
  return (source?.rows || []).map(([dataset,version,split,protocol,metric,value,variant],i) => ({
    id:paper.id+'-source-'+i, paperId:paper.id, dataset,version,split,protocol,metric,value,
    location:[source.location,variant].filter(Boolean).join(' · '), url:source.url, title:source.short,
    ...source.training,
  }))
}
