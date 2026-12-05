// T3 候选池加深实验：SEARCH_LIMIT=50 下看原查询能否召回经典 MF 论文
const BASE = 'http://localhost:8788'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const QUERIES = ['matrix factorization recommendation MovieLens', 'SVD matrix factorization MovieLens']
for (const q of QUERIES) {
  const res = await fetch(BASE + '/api/papers/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: q, yearFrom: 2005 }),
  })
  const j = await res.json()
  console.log(`\n=== ${q}（limit=50，候选 ${j.papers?.length ?? 0} 篇）===`)
  if (!j.ok) { console.log(`  失败：${j.reason}`); continue }
  for (const [i, p] of (j.papers || []).entries()) {
    const y = p.year ?? '?'
    const c = p.citationCount ?? 0
    const mark = c >= 50 ? '  ← 经典候选' : ''
    console.log(`  ${i + 1}. [${y}|引${c}] ${p.title.slice(0, 76)}${mark}`)
  }
  await sleep(12000)
}
console.log('done')
