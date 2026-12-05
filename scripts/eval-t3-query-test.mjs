// T3 检索词实验：换多组检索词看经典 MF 论文能否召回
const BASE = 'http://localhost:8787'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const QUERIES = [
  'SVD matrix factorization MovieLens',
  'probabilistic matrix factorization MovieLens',
  'matrix factorization recommender MovieLens training code',
  'collaborative filtering MovieLens implementation baseline',
]
for (const q of QUERIES) {
  const res = await fetch(BASE + '/api/papers/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: q, yearFrom: 2005 }),
  })
  const j = await res.json()
  console.log(`\n=== ${q} ===`)
  if (!j.ok) { console.log(`  失败：${j.reason}`); continue }
  for (const [i, p] of (j.papers || []).slice(0, 10).entries()) {
    console.log(`  ${i + 1}. [${p.year}|引${p.citationCount ?? 0}] ${p.title.slice(0, 80)}`)
  }
  await sleep(12000)
}
console.log('done')
