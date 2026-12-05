// 自动查找复现证据：批量（前 8 篇联网论文）与单篇入口，逐篇显示查询状态
import React, { useState } from 'react'
import { useApp, actions } from '../lib/store.jsx'
import { VERIFIED_STATUSES } from '../lib/scoring.js'

const STATUS_LABEL = {
  done: '完成：已核对运行说明',
  cached: '完成（缓存命中）',
  repo_only: '找到仓库，缺运行说明',
  none: '未找到可靠来源（待核验）',
  error: '查询失败',
}

function classify(status) {
  if (status === '已核对运行说明') return 'done'
  if (status === '找到仓库，缺运行说明') return 'repo_only'
  if (status === '待核验') return 'none'
  return 'done'
}

export async function fetchEvidence(serverBase, paper) {
  const res = await fetch(`${serverBase}/api/evidence/find`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: paper.title, authors: paper.authors, year: paper.year, externalIds: paper.externalIds || {}, paperUrl: paper.paperUrl }),
  })
  const json = await res.json()
  if (!json.ok) throw new Error(json.reason || 'find_failed')
  return json
}

export function finderStatusLine(st) {
  if (!st) return null
  const tone = st.phase === 'error' ? 'text-rose-600' : st.cls === 'repo_only' || st.cls === 'cached' ? 'text-copper' : 'text-verify'
  const label = st.phase === 'running' ? '查询中…' : st.phase === 'error' ? `查询失败（${st.error}）` : STATUS_LABEL[st.cls] || st.status
  return { tone, label, conflict: st.conflict }
}

export function useEvidenceFinder() {
  const { dispatch } = useApp()
  const [finderStates, setFinderStates] = useState({}) // paperId -> { phase, status, cls, error, conflict }

  const findFor = async (paper) => {
    setFinderStates((s) => ({ ...s, [paper.id]: { phase: 'running' } }))
    try {
      const ev = await fetchEvidence('', paper)
      dispatch(actions.applyAutoEvidence(paper.id, ev))
      const cls = ev.cached ? 'cached' : classify(ev.status)
      setFinderStates((s) => ({ ...s, [paper.id]: { phase: 'done', status: ev.status, cls, conflict: ev.conflict } }))
    } catch (e) {
      setFinderStates((s) => ({ ...s, [paper.id]: { phase: 'error', error: String(e.message || e) } }))
    }
  }

  const findBatch = async (papers) => {
    // 逐篇 + 节流：GitHub 未认证搜索 10 次/分钟，一次查证最多消耗 2-3 次配额，
    // 连续 8 篇必须间隔 8s，否则后面的论文全部 403（产品端与评测脚本同口径）
    for (let i = 0; i < papers.length; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, 8000))
      await findFor(papers[i]) // 单篇失败不影响其他
    }
  }

  return { finderStates, findFor, findBatch }
}
