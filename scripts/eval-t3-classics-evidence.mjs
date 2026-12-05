// T3 经典候选（深池 24-50 名）证据查询：看是否有仓库+训练命令
const BASE = 'http://localhost:8787'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const CANDS = [
  { rank: 24, title: 'Matrix factorization for recommendation with explicit and implicit feedback', year: 2018 },
  { rank: 26, title: 'Regularizing Matrix Factorization with User and Item Embeddings for Recommendation', year: 2018 },
  { rank: 45, title: 'Matrix Factorization With Rating Completion: An Enhanced SVD Model for Collaborative Filtering', year: 2017 },
  { rank: 48, title: 'Applying Matrix Factorization In Collaborative Filtering Recommender Systems', year: 2020 },
]
for (const it of CANDS) {
  const res = await fetch(BASE + '/api/evidence/find', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: it.title, authors: [], year: it.year, externalIds: {}, paperUrl: null }),
  })
  const ev = await res.json()
  console.log(ev.ok
    ? `深池#${it.rank} → ${ev.status} | repo=${ev.officialCode?.url ?? '-'} | ${ev.reproEntry?.note ?? '-'}`
    : `深池#${it.rank} → 查询失败 ${ev.error || ev.reason || ''}`)
  await sleep(9000)
}
console.log('done')
