// 补充复现证据表单：贴仓库/运行说明链接，登记数据集、训练/评测命令、评估指标
// level: 'checked'（已核对运行说明）| 'ran'（已实跑）
// 资格门槛：仓库链接 + 运行说明链接 + 训练/评测命令三项齐全才标记核验完成并参与复现首推
import React, { useState } from 'react'
import { useApp, actions } from '../lib/store.jsx'

export default function EvidenceForm({ paperId, onDone }) {
  const { dispatch } = useApp()
  const [codeUrl, setCodeUrl] = useState('')
  const [runUrl, setRunUrl] = useState('')
  const [dataset, setDataset] = useState('')
  const [trainCmd, setTrainCmd] = useState('')
  const [metric, setMetric] = useState('')
  const [level, setLevel] = useState('checked')
  const valid = codeUrl.trim().startsWith('http')
  const summary = [dataset && '数据集：' + dataset, trainCmd && '命令：' + trainCmd, metric && '指标：' + metric].filter(Boolean).join('｜')

  return (
    <div className="rounded-xl border border-copper/30 bg-copper/[0.05] p-3.5 space-y-2.5">
      <input
        className="w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs focus:outline-none focus:border-copper"
        placeholder="官方仓库链接（必填，https://…）"
        value={codeUrl}
        onChange={(e) => setCodeUrl(e.target.value)}
      />
      <input
        className="w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs focus:outline-none focus:border-copper"
        placeholder="运行说明链接（README 或其中小节，获得复现资格必填）"
        value={runUrl}
        onChange={(e) => setRunUrl(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-2">
        <input
          className="rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs focus:outline-none focus:border-copper"
          placeholder="数据集（如 Yelp2018）"
          value={dataset}
          onChange={(e) => setDataset(e.target.value)}
        />
        <input
          className="rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs focus:outline-none focus:border-copper"
          placeholder="评估指标（如 Recall@20）"
          value={metric}
          onChange={(e) => setMetric(e.target.value)}
        />
      </div>
      <input
        className="w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-mono focus:outline-none focus:border-copper"
        placeholder="训练/评测命令（获得复现资格必填，如 python run.py --dataset yelp2018）"
        value={trainCmd}
        onChange={(e) => setTrainCmd(e.target.value)}
      />
      <p className="text-[11px] text-copper leading-relaxed">
        复现资格门槛：仓库链接 + 运行说明链接 + 训练/评测命令三项齐全，才会标记「已核对运行说明 / 已实跑」并参与复现首推；只登记仓库时状态为「已登记仓库」，暂不参与资格判定。
      </p>
      <div className="flex flex-wrap items-center gap-3 text-xs text-ink-soft">
        <label className="flex items-center gap-1.5">
          <input type="radio" name={`evlevel-${paperId}`} checked={level === 'checked'} onChange={() => setLevel('checked')} />
          我已核对运行说明
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" name={`evlevel-${paperId}`} checked={level === 'ran'} onChange={() => setLevel('ran')} />
          我已实际跑通
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <button
          className="px-3 py-1.5 rounded-full text-xs border border-ink/15 text-ink-faint hover:border-ink/40"
          onClick={() => onDone && onDone()}
        >
          取消
        </button>
        <button
          className="px-4 py-1.5 rounded-full text-xs bg-copper text-paper hover:bg-copper/90 transition disabled:opacity-50"
          disabled={!valid}
          onClick={() => {
            dispatch(
              actions.updateEvidence(paperId, {
                codeUrl: codeUrl.trim(),
                runUrl: runUrl.trim(),
                dataset: dataset.trim(),
                trainCmd: trainCmd.trim(),
                metric: metric.trim(),
                summary,
                level,
              }),
            )
            onDone && onDone()
          }}
        >
          保存并重排
        </button>
      </div>
    </div>
  )
}

export function EvidenceToggle({ paperId, label = '+ 补充运行证据（找到 README 训练/评测小节后登记）' }) {
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <button className="text-xs text-copper hover:underline" onClick={() => setOpen(true)}>
        {label}
      </button>
    )
  }
  return <EvidenceForm paperId={paperId} onDone={() => setOpen(false)} />
}
