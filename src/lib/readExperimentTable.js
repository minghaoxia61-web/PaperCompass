// Import only explicitly labeled columns. A combined or multi-level header needs manual review.
const names = {
  dataset:['数据集','dataset'], version:['数据版本','version'],split:['数据划分','split'],
  protocol:['评测方式','protocol'],metric:['指标','metric'],value:['报告值','数值','value'],
  setting:['实验设置','model','method','setting','模型'],
  seed:['随机种子','种子','seed','random seed','random_seed'],
  ablation:['消融设置','消融','ablation','ablation setting','ablation_setting']
}
export function readExperimentTable(input) {
  const lines = input.split(/\r?\n/)
  const first = lines.findIndex(line => line.trim())
  const cells = line => line.trim().replace(/^\||\|$/g,'').split('|').map(s=>s.replace(/\*\*/g,'').trim())
  const header = cells(lines[first] || '').map(s=>s.toLowerCase())
  const index = Object.fromEntries(Object.entries(names).map(([k,aliases])=>[k,header.findIndex(s=>aliases.includes(s))]))
  const metricColumns = header.map((s,i)=>({s,i})).filter(({s})=>/^(?:ndcg|recall|precision|hr)@\d+$|^(?:auc|mrr)$/.test(s))
  const explicit = index.metric>=0 && index.value>=0
  if (index.dataset<0 || (!explicit && !metricColumns.length)) throw Error('第 '+(first < 0 ? 1 : first+1)+' 行表头需要数据集列，以及指标与数值两列或 NDCG@10 等指标列。')
  const rows=[]
  for (let i = first+1; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue
    const prefix = '第 '+(i+1)+' 行'
    const c=cells(line)
    if (c.every(s=>/^:?-+:?$/.test(s))) continue
    if (c.length!==header.length) throw Error(prefix+'有 '+c.length+' 列，表头有 '+header.length+' 列。')
    if (!c[index.dataset]) throw Error(prefix+'缺少数据集。')
    const row=Object.fromEntries(Object.entries(index).map(([k,i])=>[k,c[i] || '']))
    const results=explicit ? [{metric:row.metric,value:row.value}] : metricColumns.map(({s,i})=>({metric:s.toUpperCase(),value:c[i]}))
    for(const result of results) {
      if (!result.metric) throw Error(prefix+'缺少指标名称。')
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(result.value) || !Number.isFinite(Number(result.value))) throw Error(prefix+'的 '+result.metric+' 需要单个数值。均值、误差或百分数需注明口径并单独登记。')
      rows.push({...row,...result})
    }
  }
  if(!rows.length) throw Error('表格中需要至少一行实验。')
  return rows
}

export function classifyExperimentRows(rows, existing) {
  const fields = ['url','location','dataset','version','split','protocol','metric','value','seed','ablation']
  const key = row => JSON.stringify(fields.map(field => String(row[field] ?? '').trim()))
  const saved = new Set(existing.map(key))
  const queued = new Set()
  return rows.map(row => {
    const signature = key(row)
    const status = saved.has(signature) ? '已登记' : queued.has(signature) ? '表内重复' : '待导入'
    queued.add(signature)
    return {row, status}
  })
}
