// 复现对比：最多 3 篇并排，行 = 官方实现 / 数据集 / 训练评测入口 / 指标 / 算力
// 无证据的单元格显示「待核验」；每条有效证据带来源链接
import ExperimentTable from './ExperimentTable.jsx'
import React from 'react'
import { useApp, actions } from '../lib/store.jsx'
import { VERIFIED_STATUSES } from '../lib/scoring.js'

const ROWS = [
  { key: 'official', label: '官方实现', pick: (p) => (p.officialCode?.url ? { text: p.officialCode.status, url: p.officialCode.url } : null) },
  { key: 'dataset', label: '数据集', pick: (p) => (p.reproEntry?.note?.includes('数据集：') ? { text: p.reproEntry.note.split('｜').find((s) => s.startsWith('数据集：'))?.slice(4) || '见运行说明' } : null) },
  { key: 'cmd', label: '训练或评测入口', pick: (p) => (p.reproEntry?.note?.includes('命令：') ? { text: p.reproEntry.note.split('｜').find((s) => s.startsWith('命令：'))?.slice(3) || '见运行说明', url: p.reproEntry.url } : null) },
  { key: 'metric', label: '指标', pick: (p) => (p.reproEntry?.note?.includes('指标：') ? { text: p.reproEntry.note.split('｜').find((s) => s.startsWith('指标：'))?.slice(3) || '见运行说明' } : null) },
  { key: 'compute', label: '算力要求', pick: (p) => (p.runInstructions?.summary?.includes('算力：') ? { text: p.runInstructions.summary.split('｜').find((s) => s.startsWith('算力：'))?.slice(3) } : null) },
]

export default function CompareModal({ papers, onClose }) {
  const { dispatch } = useApp()
  if (!papers.length) return null
  return (
    <div className="fixed inset-0 z-40 bg-ink/45 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-6xl max-h-[85vh] overflow-auto rounded-3xl bg-paper border border-ink/10 shadow-xl p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <div className="text-[11px] tracking-widest text-copper font-semibold">REPRODUCIBILITY COMPARE</div>
            <h2 className="font-display font-bold text-ink text-xl mt-1">复现对比（{papers.length}/3）</h2>
          </div>
          <button className="text-ink-faint hover:text-ink text-xl leading-none px-2" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <ExperimentTable papers={papers}/>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                <th className="text-left py-2 pr-3 w-28 text-ink-faint font-medium align-top">论文</th>
                {papers.map((p) => (
                  <th key={p.id} className="text-left py-2 px-3 border-l border-ink/10 align-top min-w-44">
                    <div className="font-display font-bold text-ink leading-snug">{p.title.slice(0, 60)}{p.title.length > 60 ? '…' : ''}</div>
                    <button className="mt-1 text-[11px] text-ink-faint hover:text-rose-500" onClick={() => dispatch(actions.toggleCompare(p.id))}>移除</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.key} className="border-t border-ink/10">
                  <td className="py-3 pr-3 text-ink-faint align-top">{row.label}</td>
                  {papers.map((p) => {
                    const ev = row.pick(p)
                    return (
                      <td key={p.id} className="py-3 px-3 border-l border-ink/10 align-top text-ink-soft leading-relaxed">
                        {ev ? (
                          <>
                            {ev.url ? (
                              <a className="text-copper hover:underline" href={ev.url} target="_blank" rel="noreferrer">{ev.text} ↗</a>
                            ) : (
                              ev.text
                            )}
                            {p.autoEvidence?.sources?.[0] && (
                              <div className="mt-1">
                                <a className="text-[11px] text-ink-faint hover:text-copper underline" href={p.autoEvidence.sources[0].url} target="_blank" rel="noreferrer">
                                  证据来源 ↗
                                </a>
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-copper">待核验</span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
              <tr className="border-t border-ink/10">
                <td className="py-3 pr-3 text-ink-faint align-top">复现状态</td>
                {papers.map((p) => {
                  const st = p.reproEntry?.status || '待核验'
                  const ok = VERIFIED_STATUSES.includes(st)
                  return (
                    <td key={p.id} className={`py-3 px-3 border-l border-ink/10 align-top font-medium ${ok ? 'text-verify' : 'text-copper'}`}>
                      {st}
                      {ok && ' · 具备复现首推资格'}
                    </td>
                  )
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
