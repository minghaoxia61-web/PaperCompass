import { conditionEvidence } from '../lib/experimentChecks.js'
import React, { useState } from 'react'
import { useApp, actions, SKIP_REASONS } from '../lib/store.jsx'
import { reproEntryFeature, VERIFIED_STATUSES } from '../lib/scoring.js'
import { isHumanEvidence } from '../lib/evidence.js'
import PaperQA from './PaperQA.jsx'

function Badge({ children, tone = 'slate' }) {
  const tones = {
    slate: 'bg-paper-deep text-ink-soft border-ink/10',
    green: 'bg-[#2e7d5b]/8 text-verify border-verify/25',
    amber: 'bg-copper/10 text-copper border-copper/30',
    red: 'bg-rose-50 text-rose-700 border-rose-200',
    indigo: 'bg-ink text-paper border-ink',
  }
  return <span className={`inline-block px-2.5 py-1 rounded-full border text-[11px] leading-none ${tones[tone]}`}>{children}</span>
}

function codeTone(status) {
  return VERIFIED_STATUSES.includes(status) ? 'green' : status === '待核验' || status === '已登记仓库' ? 'amber' : 'red'
}

function FeedbackButtons({ paper, dispatch, state, actions }) {
  const events = Object.fromEntries(state.feedbackEvents.map((e) => [e.paperId + ':' + e.type, e]))
  const isFav = state.profile.favoriteIds.includes(paper.id)
  const isRead = state.profile.readIds.includes(paper.id)
  const isSkip = !!events[paper.id + ':skip']
  const [showSkipReasons, setShowSkipReasons] = useState(false)
  const [reasonSent, setReasonSent] = useState(null)
  const [showNote, setShowNote] = useState(false)
  const [noteDraft, setNoteDraft] = useState(state.notes[paper.id] || '')
  const savedNote = state.notes[paper.id]

  return (
    <div className="flex flex-wrap gap-2 pt-1">
      <button
        className={`px-4 py-2 rounded-full text-sm border transition ${
          isFav ? 'bg-copper/12 border-copper/40 text-copper' : 'border-ink/15 text-ink-soft hover:border-copper hover:text-copper'
        }`}
        onClick={() => dispatch(actions.feedback(paper.id, 'favorite'))}
        disabled={isFav}
      >
        {isFav ? '已收藏' : '收藏'}
      </button>
      <button
        className={`px-4 py-2 rounded-full text-sm border transition ${
          isRead ? 'bg-verify/10 border-verify/30 text-verify' : 'border-ink/15 text-ink-soft hover:border-verify hover:text-verify'
        }`}
        onClick={() => dispatch(actions.feedback(paper.id, 'read'))}
        disabled={isRead}
      >
        {isRead ? '已读（已过滤）' : '标记已读'}
      </button>
      <button
        className={`px-4 py-2 rounded-full text-sm border transition ${
          isSkip ? 'bg-paper-deep border-ink/10 text-ink-faint' : 'border-ink/15 text-ink-soft hover:border-ink/40'
        }`}
        onClick={() => setShowSkipReasons((v) => !v)}
        disabled={isSkip}
      >
        {isSkip ? `已跳过${reasonSent ? '（' + reasonSent + '）' : ''}` : '跳过'}
      </button>
      <button
        className={`px-4 py-2 rounded-full text-sm border transition ${
          savedNote ? 'bg-verify/10 border-verify/30 text-verify' : 'border-ink/15 text-ink-soft hover:border-verify hover:text-verify'
        }`}
        onClick={() => {
          setNoteDraft(savedNote || '')
          setShowNote((v) => !v)
        }}
      >
        {savedNote ? '笔记 ✓' : '写笔记'}
      </button>
      {showNote && (
        <div className="w-full rounded-xl border border-verify/25 bg-verify/[0.05] p-3.5 space-y-2">
          <textarea
            className="w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm leading-relaxed focus:outline-none focus:border-verify"
            rows={2}
            maxLength={200}
            placeholder="写一句阅读笔记，如：准备周末跑一遍训练脚本"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
          />
          <div className="flex gap-2 justify-end">
            <button
              className="px-4 py-1.5 rounded-full text-xs border border-ink/15 text-ink-faint hover:border-ink/40 transition"
              onClick={() => setShowNote(false)}
            >
              取消
            </button>
            <button
              className="px-4 py-1.5 rounded-full text-xs bg-verify text-white hover:bg-verify/90 transition"
              onClick={() => {
                dispatch(actions.updateNote(paper.id, noteDraft))
                setShowNote(false)
              }}
            >
              保存笔记
            </button>
          </div>
        </div>
      )}
      {savedNote && !showNote && (
        <p className="w-full text-xs text-verify bg-verify/8 border border-verify/20 rounded-xl px-3.5 py-2.5 leading-relaxed">
          我的笔记：{savedNote}
        </p>
      )}
      {showSkipReasons && !isSkip && (
        <div className="flex flex-wrap gap-2 text-xs pt-1 items-center">
          <span className="text-ink-faint py-1.5">跳过原因（记录进画像，仅影响本轮）：</span>
          {SKIP_REASONS.map((r) => (
            <button
              key={r}
              className="px-3 py-1.5 rounded-full border border-ink/12 text-ink-soft hover:border-copper hover:text-copper transition"
              onClick={() => {
                dispatch(actions.feedback(paper.id, 'skip', r))
                setReasonSent(r)
                setShowSkipReasons(false)
              }}
            >
              {r}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// 自动证据字段 → 中文标签（按数据集/命令/指标分列展示）
const EVIDENCE_FIELD_LABEL = { dataset: '数据集', trainCmd: '训练命令', evalMetric: '指标', compute: '算力' }

export default function PaperCard({ item, role, explanation, matchInfo, openPanel, highlight = false, embedded = false, finderState = null, onFindEvidence = null, inCompare = false, onToggleCompare = null }) {  const { state, dispatch } = useApp()
  const { paper, features, score, rank } = item
  const meta = features.meta
  const reproEntry = reproEntryFeature(paper)
  const autoEv = paper.autoEvidence
  const prevRank = state.session.prevRanking?.ranks?.[paper.id]

  // 右栏（阅读顺序）：标题作者 → 推荐理由 → 复现入口 → 运行说明主按钮 → 收藏/已读/笔记 → 摘要与评分明细
  if (embedded) {
    return (
      <article
        className={`lit-selected-paper relative bg-white rounded-2xl border border-ink/10 p-6 sm:p-7 space-y-4 transition-opacity ${
          highlight ? 'shadow-[0_1px_2px_rgba(30,42,68,0.05),0_14px_36px_-14px_rgba(180,113,60,0.25)]' : 'shadow-[0_1px_2px_rgba(30,42,68,0.04)]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          {highlight && <span className="px-3 py-1 rounded-full text-xs font-medium tracking-wide bg-ink text-paper">首推</span>}
          {prevRank !== undefined && prevRank !== rank && (
            <span className="text-[11px] text-copper">{state.session.prevRanking.strategyName} 下为 #{prevRank}</span>
          )}
        </div>

        <div>
          <h3 className="font-display font-bold text-ink leading-snug text-xl sm:text-2xl">{paper.title}</h3>
          <div className="mt-1.5 text-xs text-ink-faint">
            {Array.isArray(paper.authors) ? paper.authors.slice(0,8).join(', ')+(paper.authors.length>8?' 等':'') : paper.authors} · {paper.venue} · {paper.year}
          </div>
          {paper.querySource === 'sup' && (
            <div className="mt-1 text-[11px] text-copper">来自补充查询{paper.supRank ? `（补充查询第 ${paper.supRank} 名）` : ''}</div>
          )}
          {paper.querySource === 'both' && (
            <div className="mt-1 text-[11px] text-ink-soft">
              两路查询均召回 · 主查询第 {paper.origRank} 名 · 补充查询第 {paper.supRank} 名
            </div>
          )}
        </div>

        {explanation && (
          <div className="space-y-1.5 text-sm leading-relaxed">
            <p className="text-ink-soft">
              <span className="font-medium text-ink">为什么值得读：</span>
              {explanation.reason}
            </p>
            <p className="text-ink-soft/90">{explanation.whyNow}</p>
          </div>
        )}

        {/* 复现可行性：状态 + 下一步指引；本轮没有可复现论文时用户也知道接下来做什么 */}
        {(() => {
          const hasRun = VERIFIED_STATUSES.includes(meta.run.status) && meta.run.url
          const hasRepo = !!meta.code.url
          const verified = VERIFIED_STATUSES.includes(reproEntry.status)
          const registered = reproEntry.status === '已登记仓库' || reproEntry.status === '待核验'
          const tone = verified ? 'bg-verify/8 border-verify/25 text-verify' : registered ? 'bg-copper/10 border-copper/30 text-copper' : 'bg-paper-deep border-ink/10 text-ink-soft'
          return (
            <div className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed border ${tone} space-y-1.5`}>
              <div>
                <span className="font-medium shrink-0">现在能不能复现：{verified ? '可以，运行入口已核验' : registered ? '还差一步，运行入口待补齐' : '暂无可核验的运行入口'}</span>
                {reproEntry.note && <span className="opacity-90"> · {reproEntry.note}</span>}
              </div>
              {!verified && (
                <p className="opacity-80">
                  {hasRepo
                    ? '下一步：打开官方仓库找到 README 的训练/评测小节，补充运行说明链接与命令后，这篇论文即可参与复现首推。'
                    : '下一步：先读原文确认有无官方代码；找到仓库后回来登记，补齐运行说明与命令即可参与复现首推。'}
                </p>
              )}
              {autoEv && (
                <div className="pt-1 border-t border-current/15 space-y-1">
                  <div>
                    查询状态：自动查找{autoEv.checkedAt ? ` · ${new Date(autoEv.checkedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : ''}{autoEv.cached ? ' · 缓存命中' : ''}{autoEv.conflict ? ' · 来源存在冲突：' + autoEv.conflict : ''}
                  </div>
                  {isHumanEvidence(paper) && <div className="opacity-80">自动结果已单独保存；这篇论文的复现记录以你的人工核验为准（{reproEntry.status}），排序不受自动结果影响。</div>}
                  {/* 数据集绑定核对：用户指定的数据集必须出现在证据数据集中，否则该复现入口对该数据集仍属待核验 */}
                  {(() => {
                    const target = state.task?.dataset
                    if (!target || !autoEv) return null
                    const [check] = conditionEvidence(paper, [{ field:'dataset', label:target }])
                    const supported = check.ok
                    return (
                      <div className={supported ? 'text-verify' : 'text-copper'}>
                        目标数据集「{target}」：{supported
                          ? '证据支持 ✓（运行说明中包含该数据集）'
                          : '待核验 · 请核对原文中的目标数据集和对应运行命令'}
                      </div>
                    )
                  })()}
                  {(autoEv.quotes || []).length > 0 && (
                    <ul className="space-y-1">
                      {autoEv.quotes.slice(0, 3).map((q, i) => (
                        <li key={i} className="leading-relaxed">
                          <span className="font-medium">{EVIDENCE_FIELD_LABEL[q.field] || q.field}：</span>「{q.quote.slice(0, 80)}…」
                        </li>
                      ))}
                    </ul>
                  )}
                  {(autoEv.sources || []).length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {autoEv.sources.map((s) => (
                        <a key={s.url} className="underline hover:opacity-80" href={s.url} target="_blank" rel="noreferrer">
                          来源：{s.label} ↗
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })()}

        {/* 主按钮按「复现入口」状态分级：只有原文→读原文；有仓库未核验→看仓库+补充证据；复现入口核验后→查看运行说明 */}
        {(() => {
          const reproVerified = VERIFIED_STATUSES.includes(reproEntry.status)
          const hasRepo = !!meta.code.url
          const runUrl = meta.run.url || reproEntry.url
          return (
            <div className="flex flex-wrap items-center gap-2.5">
              {reproVerified && <a className="lit-primary-link" href={runUrl || paper.paperUrl} target="_blank" rel="noreferrer">查看运行说明 ↗</a>}
              {!reproVerified && hasRepo && <a className="lit-primary-link" href={meta.code.url} target="_blank" rel="noreferrer">看仓库 ↗</a>}
              {!reproVerified && !hasRepo && <a className="lit-primary-link" href={paper.paperUrl} target="_blank" rel="noreferrer">读原文 ↗</a>}
              {hasRepo && <a className="px-4 py-2 rounded-full text-sm border border-copper/40 text-copper hover:bg-copper/10 transition" href={meta.code.url} target="_blank" rel="noreferrer">官方仓库 ↗</a>}
              {reproVerified && runUrl && meta.run.url !== runUrl && <a className="px-4 py-2 rounded-full text-sm border border-ink/15 text-ink hover:border-copper hover:text-copper transition" href={meta.run.url} target="_blank" rel="noreferrer">运行说明 ↗</a>}
              <a className="px-4 py-2 rounded-full text-sm border border-ink/15 text-ink hover:border-copper hover:text-copper transition" href={paper.paperUrl} target="_blank" rel="noreferrer">论文原文 ↗</a>
              {(paper.altUrls || []).map((u) => (
                <a key={u} className="px-4 py-2 rounded-full text-sm border border-ink/15 text-ink-soft hover:border-copper hover:text-copper transition" href={u} target="_blank" rel="noreferrer">{/arxiv\.org/.test(u) ? 'arXiv 预印本 ↗' : '备用链接 ↗'}</a>
              ))}
            </div>
          )
        })()}
        {state.session.papers && !VERIFIED_STATUSES.includes(reproEntry.status) && onFindEvidence && (
          <button
            className="px-4 py-2 rounded-full text-sm border border-verify/40 text-verify hover:bg-verify/10 transition disabled:opacity-50"
            disabled={finderState?.phase === 'running'}
            onClick={() => onFindEvidence(paper)}
          >
            {finderState?.phase === 'running' ? '查找证据中…' : '查找复现证据'}
          </button>
        )}

        <PaperQA paper={paper} />
        {onToggleCompare && (
          <button
            className={`px-4 py-2 rounded-full text-sm border transition ${inCompare ? 'bg-ink text-paper border-ink' : 'border-ink/15 text-ink-soft hover:border-copper hover:text-copper'}`}
            onClick={() => onToggleCompare(paper.id)}
          >
            {inCompare ? '已加入对比 ✓' : '加入复现对比'}
          </button>
        )}

        <FeedbackButtons paper={paper} dispatch={dispatch} state={state} actions={actions} />
        <button
          type="button"
          className="rounded-md border border-ink/15 px-3 py-2 text-sm text-copper hover:bg-paper-deep"
          onClick={() => openPanel('replication', paper.id)}
        >
          {state.replications[paper.id] ? '编辑复现记录' : '创建复现记录'}
        </button>

        {paper.abstract && (
          <details className="rounded-xl border border-ink/10 bg-paper-deep/40 px-3.5 py-2.5">
            <summary className="cursor-pointer text-xs font-medium text-ink-soft">摘要</summary>
            <p className="mt-2 text-xs text-ink-soft leading-relaxed">{paper.abstract}</p>
          </details>
        )}

        <div className="flex flex-wrap gap-1.5">
          <Badge tone="indigo">综合匹配 {(score * 100).toFixed(1)} 分 · 第 {rank} 名</Badge>
          <Badge>难度 {paper.difficultyKnown === false ? '未核验·按中等' : meta.difficulty.label}</Badge>
          <Badge tone={codeTone(meta.code.status)}>
            官方代码 {meta.code.status}
            {meta.code.score === 1 ? '' : '（不加分）'}
          </Badge>
          <Badge tone={meta.run.score === 1 ? 'green' : 'slate'}>运行说明 {meta.run.status}</Badge>
        </div>
        {matchInfo?.relationToRead && (
          <p className="text-xs text-verify bg-verify/8 border border-verify/20 rounded-xl px-3.5 py-2.5 leading-relaxed">
            与已读的关系：{matchInfo.relationToRead}
          </p>
        )}
        {(matchInfo?.topicMatched.length > 0 || matchInfo?.prerequisites.length > 0) && (
          <div className="text-xs text-ink-faint space-y-0.5">
            {matchInfo.topicMatched.length > 0 && <p>主题匹配证据：{matchInfo.topicMatched.join('、')}</p>}
            {matchInfo.prerequisites.length > 0 && <p>先修知识：{matchInfo.prerequisites.join('、')}</p>}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1 border-t border-ink/10">
          <button className="px-4 py-2 rounded-full text-sm bg-ink text-paper hover:bg-ink/90 transition" onClick={() => openPanel('detail', paper.id)}>
            论文详情
          </button>
          <button className="px-4 py-2 rounded-full text-sm border border-ink/15 text-ink hover:border-copper hover:text-copper transition" onClick={() => openPanel('explain', paper.id)}>
            为什么是它？
          </button>
        </div>
      </article>
    )
  }

  return (
    <article
      className={`pc-paper-card relative bg-white rounded-2xl border border-ink/10 p-6 sm:p-7 space-y-4 transition-opacity ${
        highlight ? 'shadow-[0_1px_2px_rgba(30,42,68,0.05),0_14px_36px_-14px_rgba(180,113,60,0.25)]' : 'shadow-[0_1px_2px_rgba(30,42,68,0.04)]'
      }`}
    >
      {highlight && <span className="absolute left-0 top-6 bottom-6 w-1 rounded-r bg-copper" aria-hidden />}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          className={`px-3 py-1 rounded-full text-xs font-medium tracking-wide ${
            highlight ? 'bg-ink text-paper' : 'bg-paper-deep text-ink-soft border border-ink/10'
          }`}
        >
          {role}
        </span>
        {prevRank !== undefined && prevRank !== rank && (
          <span className="text-[11px] text-copper">{state.session.prevRanking.strategyName} 下为 #{prevRank}</span>
        )}
        <span className="ml-auto flex flex-wrap gap-1.5 justify-end">
          <Badge tone="indigo">综合匹配 {(score * 100).toFixed(1)} 分</Badge>
          <Badge>难度 {paper.difficultyKnown === false ? '未核验·按中等' : meta.difficulty.label}</Badge>
          <Badge tone={codeTone(meta.code.status)}>
            官方代码 {meta.code.status}
            {meta.code.score === 1 ? '' : '（不加分）'}
          </Badge>
          <Badge tone={meta.run.score === 1 ? 'green' : 'slate'}>运行说明 {meta.run.status}</Badge>
        </span>
      </div>

      <div>
        <h3 className={`font-display font-bold text-ink leading-snug ${highlight ? 'text-xl sm:text-2xl' : 'text-lg'}`}>{paper.title}</h3>
        <div className="mt-1.5 text-xs text-ink-faint">
          {Array.isArray(paper.authors) ? paper.authors.slice(0,8).join(', ')+(paper.authors.length>8?' 等':'') : paper.authors} · {paper.venue} · {paper.year}
        </div>
      </div>

      {explanation && (
        <div className="space-y-1.5 text-sm leading-relaxed">
          <p className="text-ink-soft">
            <span className="font-medium text-ink">推荐理由：</span>
            {explanation.reason}
          </p>
          <p className="text-ink-soft/90">{explanation.whyNow}</p>
        </div>
      )}

      <FeedbackButtons paper={paper} dispatch={dispatch} state={state} actions={actions} />

      <div className="flex flex-wrap gap-2 pt-1">
        <button className="px-4 py-2 rounded-full text-sm bg-ink text-paper hover:bg-ink/90 transition" onClick={() => openPanel('detail', paper.id)}>
          论文详情
        </button>
        {meta.code.url && (
          <a className="px-4 py-2 rounded-full text-sm border border-copper/40 text-copper hover:bg-copper/10 transition" href={meta.code.url} target="_blank" rel="noreferrer">
            官方仓库 ↗
          </a>
        )}
        <a className="px-4 py-2 rounded-full text-sm text-ink-faint hover:text-ink-soft transition" href={paper.paperUrl} target="_blank" rel="noreferrer">
          论文原文 ↗
        </a>
      </div>
    </article>
  )
}
