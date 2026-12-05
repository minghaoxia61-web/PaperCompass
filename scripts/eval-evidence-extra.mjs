// 给复测任务 T3/T4/T5 合并前 10 中未查过证据的论文补跑 /api/evidence/find（9s 节流防 GitHub 限流）
const BASE = 'http://localhost:8787'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const EXTRA = [
  // T3 前十（rank 2 GCN-MF 已查）
  { task: 'T3', rank: 4, title: 'A Synergistic Approach with Adaptive KNN and Matrix Factorization for Enhancing Movie Recommendations', year: 2024, paperUrl: 'https://doi.org/10.1145/3654522.3654581' },
  { task: 'T3', rank: 6, title: 'Normalized Matrix Factorization with Implicit FeedBack and Baseline Predictor', year: 2020, paperUrl: 'https://doi.org/10.1109/CISP-BMEI51763.2020.9263526' },
  { task: 'T3', rank: 8, title: 'Optimization of hybrid-based Collaborative Filtering using Matrix Factorization, Feedforward Neural Network, and XGBoost', year: 2026, paperUrl: 'https://doi.org/10.56741/jnest.v5i02.1356' },
  { task: 'T3', rank: 10, title: 'Evolving Matrix-Factorization-Based Collaborative Filtering Using Genetic Programming', year: 2020, paperUrl: 'https://doi.org/10.3390/app10020675' },
  // T4 前十（rank 1/3/5 已查）
  { task: 'T4', rank: 2, title: 'Understanding the Relation of User and News Representations in Content-Based Neural News Recommendation', year: 2022, paperUrl: 'https://doi.org/10.48550/arXiv.2207.14704' },
  { task: 'T4', rank: 4, title: 'Comprehensive Comparative Analysis of the Personalization Diversity Trade-off in News Recommendation Systems', year: 2026, paperUrl: 'https://doi.org/10.63635/mrj.v2i2.285' },
  { task: 'T4', rank: 6, title: 'NewsReX: An Open-Source Multi-Framework for Neural News Recommendation', year: 2025, paperUrl: 'https://doi.org/10.1145/3799682.3840209' },
  { task: 'T4', rank: 10, title: 'Neural News Recommendation with Collaborative News Encoding and Structural User Encoding', year: 2021, paperUrl: 'https://doi.org/10.48550/arXiv.2109.00750' },
  // T5 前十（rank 1/2/3/4 已查）
  { task: 'T5', rank: 6, title: 'GLoSS: Generative Language Models with Semantic Search for Sequential Recommendation', year: 2025, paperUrl: 'https://doi.org/10.48550/arXiv.2506.01910' },
  { task: 'T5', rank: 8, title: 'An Embarrassingly Simple Graph Heuristic Reveals Shortcut-Solvable Benchmarks for Sequential Recommendation', year: 2026, paperUrl: 'https://doi.org/10.48550/arXiv.2605.07125' },
  { task: 'T5', rank: 10, title: 'DISR: Distributional Item Representations for Sequential Recommendation', year: 2026, paperUrl: 'https://doi.org/10.14569/ijacsa.2026.0170892' },
]

for (const it of EXTRA) {
  const res = await fetch(BASE + '/api/evidence/find', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: it.title, authors: [], year: it.year, externalIds: {}, paperUrl: it.paperUrl }),
  })
  const ev = await res.json()
  const line = ev.ok
    ? `${it.task} #${it.rank} → ${ev.status} | repo=${ev.officialCode?.url ?? '-'} | ${ev.reproEntry?.note ?? '-'} | quotes=${(ev.quotes || []).length}`
    : `${it.task} #${it.rank} → 查询失败 ${ev.error || ev.reason || ''}`
  console.log(line)
  await sleep(9000)
}
console.log('done')
