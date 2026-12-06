import { useState } from 'react'
import { useApp } from '../lib/store.jsx'
import { askPaper } from '../lib/online.js'

// 每篇论文的问答线程（内存态：切换论文换上下文，切回恢复；不持久化）
const threads = new Map()

const QUICK_QUESTIONS = ['是否满足我的复现条件？', '实验设置是什么？', '下一步该核对什么？']

const ERROR_LABEL = {
  llm_not_configured: '问答模型未配置——本次仅影响提问，论文详情与证据仍可正常浏览。',
  llm_timeout: '回答超时（模型无响应），请稍后重试；论文详情与证据不受影响。',
  network_error: '网络异常，请重试。',
}

export default function PaperQA({ paper }) {
  const { state } = useApp()
  const thread = threads.get(paper.id) || { items: [] }
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [, force] = useState(0)

  const save = () => {
    threads.set(paper.id, thread)
    force((n) => n + 1)
  }

  const ask = async (question) => {
    const q = (question || '').trim()
    if (!q || busy) return
    setInput('')
    thread.items.push({ role: 'user', text: q })
    const loadingItem = { role: 'assistant', text: '', loading: true }
    thread.items.push(loadingItem)
    save()
    setBusy(true)
    const human = state.replications[paper.id]
    const result = await askPaper({
      paper: {
        title: paper.title,
        year: paper.year,
        venue: paper.venue,
        paperUrl: paper.paperUrl || paper.url || null,
        altUrls: paper.altUrls || [],
        abstract: paper.abstract || null,
        officialCode: { url: paper.officialCode?.url || null },
      },
      autoEvidence: paper.autoEvidence || null,
      humanEvidence: human
        ? {
            status: human.status,
            dataset: human.dataset,
            command: human.command,
            metric: human.metric,
            environment: human.environment,
            result: human.result,
          }
        : null,
      target: {
        text: state.task?.text || '',
        goalType: state.task?.goalType || null,
        dataset: state.task?.dataset || null,
        officialCodeOnly: !!state.task?.officialCodeOnly,
        preferCode: !!state.task?.preferCode,
      },
      question: q,
    })
    setBusy(false)
    if (result.ok) {
      Object.assign(loadingItem, { role: 'assistant', text: result.answer, sources: result.sources || [] })
    } else {
      Object.assign(loadingItem, { role: 'assistant', text: '', error: ERROR_LABEL[result.reason] || `问答服务异常（${result.reason}）；论文详情与证据不受影响。` })
    }
    save()
  }

  return (
    <div className="border-t border-ink/10 pt-4 space-y-3" data-testid="paper-qa">
      <div className="text-xs font-semibold text-copper tracking-widest">问这篇论文</div>
      <p className="text-xs text-ink-faint leading-relaxed">
        回答只依据本页论文信息、课题目标条件与已保存的证据；材料不足会标「待核对」并指出该核对哪一项。
      </p>
      <div className="flex flex-wrap gap-2">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            className="px-3 py-1.5 rounded-full border border-ink/15 text-xs text-ink-soft hover:border-copper hover:text-copper transition disabled:opacity-50"
            disabled={busy}
            onClick={() => ask(q)}
          >
            {q}
          </button>
        ))}
      </div>
      {thread.items.length > 0 && (
        <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
          {thread.items.map((item, i) =>
            item.role === 'user' ? (
              <div key={i} className="text-sm text-ink bg-paper-deep rounded-xl rounded-tr-sm px-3.5 py-2 ml-8">
                {item.text}
              </div>
            ) : (
              <div key={i} className="text-sm text-ink-soft border border-ink/10 rounded-xl rounded-tl-sm px-3.5 py-2.5 mr-8 space-y-2">
                {item.loading ? (
                  <span className="text-ink-faint">正在结合证据回答…</span>
                ) : item.error ? (
                  <span className="text-copper">{item.error}</span>
                ) : (
                  <span className="whitespace-pre-wrap leading-relaxed">{item.text}</span>
                )}
                {item.sources?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {item.sources.map((s) => (
                      <a
                        key={s.tag}
                        className="px-2 py-0.5 rounded-full bg-paper-deep border border-ink/10 text-[11px] text-ink-soft hover:border-copper hover:text-copper transition"
                        href={s.url}
                        target="_blank"
                        rel="noreferrer"
                        title={`${s.tag} ${s.label}`}
                      >
                        {s.tag} {s.label} ↗
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ),
          )}
        </div>
      )}
      <div className="flex gap-2">
        <input
          className="flex-1 min-w-0 px-3.5 py-2 rounded-xl border border-ink/15 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:border-copper"
          placeholder="围绕这篇论文自由提问…"
          value={input}
          disabled={busy}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) ask(input)
          }}
        />
        <button
          className="px-4 py-2 rounded-xl bg-ink text-paper text-sm hover:bg-ink/90 transition disabled:opacity-50"
          disabled={busy || !input.trim()}
          onClick={() => ask(input)}
        >
          {busy ? '回答中…' : '提问'}
        </button>
      </div>
    </div>
  )
}
