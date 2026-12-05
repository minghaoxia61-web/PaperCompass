import React from 'react'
import { useApp } from '../lib/store.jsx'
import { ALL_PAPERS } from '../lib/agents.js'
import { STRATEGIES, FEATURE_LABELS } from '../lib/scoring.js'

// 推荐解释面板：不只显示总分，逐项展示特征分 × 权重 = 贡献
export default function ExplainPanel({ paperId, onClose }) {
  const { state } = useApp()
  const paper = ALL_PAPERS.find((p) => p.id === paperId)
  const features = state.session.featureSnapshot?.[paperId]
  if (!paper || !features) return null

  const current = STRATEGIES[state.task.goalType]
  const otherKey = state.task.goalType === 'explore' ? 'reproduce' : 'explore'
  const other = STRATEGIES[otherKey]

  function scoreWith(weights) {
    return Object.keys(weights).reduce((sum, k) => sum + weights[k] * features[k], 0)
  }

  const rows = Object.keys(current.weights)

  return (
    <div className="fixed inset-0 z-30 bg-ink/45 flex items-end sm:items-center justify-center p-0 sm:p-6" onClick={onClose}>
      <div
        className="bg-white w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl p-6 sm:p-8 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-ink">为什么是这篇？</h2>
            <p className="text-xs text-ink-faint mt-1">{paper.title}</p>
          </div>
          <button className="text-ink-faint hover:text-ink text-2xl leading-none shrink-0" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <div className="rounded-2xl border border-ink/10 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-paper-deep text-xs text-ink-faint">
              <tr>
                <th className="text-left px-3.5 py-2.5 font-medium">特征</th>
                <th className="text-right px-3.5 py-2.5 font-medium">特征分（0–1）</th>
                <th className="text-right px-3.5 py-2.5 font-medium">权重</th>
                <th className="text-right px-3.5 py-2.5 font-medium">贡献</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((k) => {
                const f = features[k]
                const w = current.weights[k]
                const bar = Math.round(f * 100)
                return (
                  <tr key={k} className="border-t border-ink/8">
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="w-16 shrink-0 text-ink">{FEATURE_LABELS[k]}</span>
                        <div className="h-1.5 w-24 bg-paper-deep rounded-full overflow-hidden">
                          <div className="h-full bg-copper rounded-full" style={{ width: `${bar}%` }} />
                        </div>
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono text-xs text-ink-soft">{f.toFixed(2)}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono text-xs text-ink-soft">{(w * 100).toFixed(0)}%</td>
                    <td className="px-3.5 py-2.5 text-right font-mono text-xs font-semibold text-ink">{(w * f * 100).toFixed(1)}</td>
                  </tr>
                )
              })}
              <tr className="border-t border-ink/15 bg-paper-deep/60">
                <td className="px-3.5 py-2.5 font-semibold text-ink" colSpan={3}>
                  综合匹配分（{current.name}策略）
                </td>
                <td className="px-3.5 py-2.5 text-right font-mono font-bold text-copper">{(scoreWith(current.weights) * 100).toFixed(1)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl bg-copper/[0.07] border border-copper/25 p-4 text-sm space-y-1.5">
          <div className="font-medium text-copper">换个策略会怎样？</div>
          <p className="text-xs text-ink-soft leading-relaxed">
            {other.name}策略下该论文得 <span className="font-mono font-semibold">{(scoreWith(other.weights) * 100).toFixed(1)}</span> 分
            （当前{current.name}策略 {scoreWith(current.weights) > scoreWith(other.weights) ? '更高' : '更低'}）。
            {other.key === 'reproduce'
              ? '复现策略将官方代码与运行说明权重提高到 20%+20%，未核验的证据不加分。'
              : '探索策略更看重主题与难度匹配。'}
          </p>
        </div>

        <div className="text-xs text-ink-faint space-y-1.5 leading-relaxed">
          <p>· 特征由程序计算：主题匹配基于兴趣交集，难度匹配基于论文难度与你的水平的距离。</p>
          <p>· 官方代码 / 运行说明只有「已核验」才计 1 分；待核验与暂未找到计 0 分，保证证据可靠。</p>
          <p>· 排序完全确定性：同分按论文 ID 排序，相同输入永远得到相同结果。</p>
        </div>
      </div>
    </div>
  )
}
