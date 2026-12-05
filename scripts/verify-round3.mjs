// 第三轮验收：双查询合并去重 + parse 新字段（supplementalQuery / dataset）
import assert from 'node:assert'
import { mergeS2Searches } from '../server/index.mjs'
import { validateProfileOutput } from '../server/index.mjs'

// ---------- mergeS2Searches：轮询交错 ----------
const mk = (id, title, url) => ({ id: `s2-${id}`, s2PaperId: id, title, paperUrl: url || null, relevanceScore: 1, year: 2024, venue: 'v' })
const orig = [
  mk('a1', 'MIND: A Large-scale Dataset for News Recommendation'),
  mk('a2', 'Cross-lingual News Recommendation'),
  mk('a3', 'SentiEntityRec: Entity-level sentiment perception'),
]
const sup = [
  mk('b1', 'NewsReX: An Open-Source Multi-Framework for Neural News Recommendation'),
  // 与 orig[0] 同一篇（DOI url 相同）→ 应被去重
  mk('a1', 'MIND: A Large-scale Dataset for News Recommendation', 'https://doi.org/10.18653/v1/2020.acl-main.331'),
  mk('b2', 'Neural News Recommendation with Collaborative News Encoding'),
]
// orig[0] 带 DOI，验证 sup 里的同 DOI 条目被识别
orig[0].paperUrl = 'https://doi.org/10.18653/v1/2020.acl-main.331'

const merged = mergeS2Searches(orig, sup)
assert.strictEqual(merged.length, 5, `合并后应为 5 篇（a1 被去重），实际 ${merged.length}`)
// 轮询交错顺序：i=0: a1,b1；i=1: a2,(a1 重复被跳过)；i=2: a3,b2
assert.deepStrictEqual(merged.map((p) => p.s2PaperId), ['a1', 'b1', 'a2', 'a3', 'b2'])
assert.strictEqual(merged[1].querySource, 'sup')
assert.strictEqual(merged[1].supRank, 1)
assert.strictEqual(merged[0].origRank, 1)
assert.strictEqual(merged[0].querySource, 'orig')
// relevanceScore 按合并后名次重排
assert.strictEqual(merged[0].relevanceScore, 1)
assert.strictEqual(merged[1].relevanceScore, 0.95)
assert.strictEqual(merged[4].relevanceScore, 0.8)

// 规范化标题去重：同一篇论文不同写法
const merged2 = mergeS2Searches([mk('c1', 'MIND  A  Large-scale   Dataset')], [mk('c2', 'mind: a large-scale dataset')])
assert.strictEqual(merged2.length, 1, '规范化标题相同应去重')

// 空补充查询：只返回主查询
const merged3 = mergeS2Searches(orig, [])
assert.strictEqual(merged3.length, 3)
assert.ok(merged3.every((p) => p.querySource === 'orig'))

// ---------- validateProfileOutput：supplementalQuery / dataset ----------
const ok1 = validateProfileOutput({ searchQuery: 'news recommendation MIND', supplementalQuery: 'neural news recommendation MIND baseline', dataset: 'MIND-small' })
assert.strictEqual(ok1.supplementalQuery, 'neural news recommendation MIND baseline')
assert.strictEqual(ok1.dataset, 'MIND-small')
// 与主查询相同 → null
const ok2 = validateProfileOutput({ searchQuery: 'news recommendation MIND', supplementalQuery: 'news recommendation MIND' })
assert.strictEqual(ok2.supplementalQuery, null)
// 数据集过短/缺失 → null
const ok3 = validateProfileOutput({ searchQuery: 'abc', supplementalQuery: 'abc baseline', dataset: 'M' })
assert.strictEqual(ok3.dataset, null)
assert.strictEqual(ok3.supplementalQuery, 'abc baseline')
// 未提供 → null，不报错
const ok4 = validateProfileOutput({ searchQuery: 'abc' })
assert.strictEqual(ok4.supplementalQuery, null)
assert.strictEqual(ok4.dataset, null)

console.log('verify-round3: 全部通过')
