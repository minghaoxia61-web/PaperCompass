// 「问这篇论文」客户端：材料与问题一起发给服务端，失败时返回结构化原因（不抛错）
export async function askPaper(payload) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 45000) // 服务端 LLM 超时 30s + 余量
  try {
    const res = await fetch('/api/papers/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    })
    if (!res.ok) return { ok: false, reason: `http_${res.status}` }
    return await res.json()
  } catch (e) {
    return { ok: false, reason: e.name === 'AbortError' ? 'llm_timeout' : 'network_error' }
  } finally {
    clearTimeout(timer)
  }
}

// 联网召回客户端：走本地服务端 /api/papers/search（Semantic Scholar 代理，凭证在后端）
const SEARCH_TIMEOUT_MS = 32000 // 双查询串行 + 合并，比单查询更慢，放宽超时

export async function searchPapers({ searchQuery, yearFrom = null }) {
  if (!searchQuery || !searchQuery.trim()) return { ok: false, reason: 'no_query' }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), SEARCH_TIMEOUT_MS)
  try {
    const res = await fetch('/api/papers/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: searchQuery.trim(), yearFrom, structured:true }),
      signal: ctrl.signal,
    })
    if (!res.ok) return { ok: false, reason: `http_${res.status}` }
    return await res.json()
  } catch (e) {
    return { ok: false, reason: e.name === 'AbortError' ? 'search_timeout' : 'search_unreachable' }
  } finally {
    clearTimeout(timer)
  }
}

// 双查询检索：主查询 + 补充查询，服务端轮询交错合并去重；
// 补充查询限流/失败时不阻塞（partial=true，仅返回主查询结果与各查询状态）
export async function searchPapersMulti({ queries, yearFrom = null }) {
  const qs = (queries || []).filter((q) => q && q.trim()).map((q) => q.trim()).slice(0, 2)
  if (!qs.length) return { ok: false, reason: 'no_query' }
  if (qs.length === 1) return searchPapers({ searchQuery: qs[0], yearFrom })
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), SEARCH_TIMEOUT_MS * 2 + 2000)
  try {
    const res = await fetch('/api/papers/search-multi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries: qs, yearFrom, structured:true }),
      signal: ctrl.signal,
    })
    if (!res.ok) return { ok: false, reason: `http_${res.status}` }
    return await res.json()
  } catch (e) {
    return { ok: false, reason: e.name === 'AbortError' ? 'search_timeout' : 'search_unreachable' }
  } finally {
    clearTimeout(timer)
  }
}

export const SEARCH_ERROR_LABEL = {
  no_query: '未生成检索词',
  rate_limited: 'Semantic Scholar 限流，请稍后重试',
  search_timeout: '检索超时',
  search_unreachable: '检索服务不可达（本地服务未启动）',
  upstream_unreachable: '暂时无法连接论文数据源',
  empty_result: '没有返回论文',
  bad_request: '检索词格式无效',
}


export function searchCacheKey(queries,yearFrom) {
  return JSON.stringify([queries.filter(Boolean).map(q=>q.trim()),yearFrom || null])
}

export function searchMessage(query,reason) {
  if(reason==='empty_result') return '「'+query+'」没有找到论文。可以缩短检索词或放宽年份。'
  return '「'+query+'」检索未完成。'+(SEARCH_ERROR_LABEL[reason] || '论文服务暂时不可用，请稍后重试。')
}
