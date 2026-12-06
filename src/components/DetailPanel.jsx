import React, { useState } from 'react'
import { useApp, actions } from '../lib/store.jsx'
import { ALL_PAPERS } from '../lib/agents.js'
import { FEATURE_LABELS, VERIFIED_STATUSES } from '../lib/scoring.js'
import EvidenceForm from './EvidenceForm.jsx'

function Section({ title, children }) {
  return (
    <div>
      <div className="text-xs font-semibold text-copper tracking-widest">{title}</div>
      <div className="mt-1.5 text-sm text-ink-soft leading-relaxed">{children}</div>
    </div>
  )
}

function EvidenceRow({ label, status, url, note }) {
  const tone = VERIFIED_STATUSES.includes(status)
    ? 'text-verify'
    : status === '待核验' || status === '已登记仓库'
      ? 'text-copper'
      : 'text-ink-faint'
  return (
    <div className="flex flex-wrap items-baseline gap-2 text-sm">
      <span className="w-24 shrink-0 text-ink-faint">{label}</span>
      <span className={`font-medium ${tone}`}>{status}</span>
      {url && (
        <a className="text-copper hover:underline text-xs" href={url} target="_blank" rel="noreferrer">
          打开链接 ↗
        </a>
      )}
      {note && <span className="text-xs text-ink-faint">{note}</span>}
    </div>
  )
}

// EvidenceForm 已抽为共享组件 src/components/EvidenceForm.jsx
import PaperQA from './PaperQA.jsx'

export default function DetailPanel({ paperId, onClose, openExplain }) {
  const { state } = useApp()
  // 联网论文来自会话候选，本地演示论文来自内置库
  const paper = (state.session.papers || []).find((p) => p.id === paperId) || ALL_PAPERS.find((p) => p.id === paperId)
  if (!paper) return null
  const features = state.session.featureSnapshot?.[paperId]
  const isOnline = !!state.session.papers
  const evidenceComplete = VERIFIED_STATUSES.includes(paper.officialCode?.status || '暂未找到')
  const paperUrl = paper.paperUrl || paper.url || null

  return (
    <div className="fixed inset-0 z-30 bg-ink/45 flex items-end sm:items-center justify-center p-0 sm:p-6" onClick={onClose}>
      <div
        className="bg-white w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl p-6 sm:p-8 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 className="font-display text-xl font-bold text-ink leading-snug">{paper.title}</h2>
          <button className="text-ink-faint hover:text-ink text-2xl leading-none shrink-0" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
        <div className="text-xs text-ink-faint">
          {paper.authors} · {paper.venue} · {paper.year ?? '年份未标注'} · 摘要来源：{paper.abstractSource ?? '人工整理'}
        </div>

        {paper.topics?.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {paper.topics.map((t) => (
              <span key={t} className="px-3 py-1 rounded-full bg-paper-deep text-ink-soft border border-ink/10 text-xs">
                {t}
              </span>
            ))}
            <span className="px-3 py-1 rounded-full bg-paper-deep text-ink-soft border border-ink/10 text-xs">难度 {paper.difficulty}/5</span>
          </div>
        )}
        {paper.difficultyKnown === false && (
          <p className="text-xs text-ink-faint">联网结果未核验难度，推荐计算按「中等」处理；核验后可手动调整。</p>
        )}

        <Section title="摘要">{paper.abstract || '未提供摘要，可打开原文查看'}</Section>
        {paper.researchQuestion && <Section title="研究问题">{paper.researchQuestion}</Section>}
        {paper.coreMethod && <Section title="核心方法">{paper.coreMethod}</Section>}
        {paper.experimentalSetup && <Section title="实验设置">{paper.experimentalSetup}</Section>}
        {paper.conclusion && <Section title="主要结论">{paper.conclusion}</Section>}
        {paper.prerequisites?.length > 0 && (
          <Section title="先修知识">{paper.prerequisites.join('、')}（难度依据：{paper.difficultyRationale}）</Section>
        )}

        <div className="border-t border-ink/10 pt-4 space-y-1.5">
          <div className="text-xs font-semibold text-copper tracking-widest">代码与数据证据</div>
          <EvidenceRow label="官方代码" status={paper.officialCode?.status || '暂未找到'} url={paper.officialCode?.url} note={paper.officialCode?.note} />
          <EvidenceRow
            label="运行说明"
            status={paper.runInstructions?.status || '暂未找到'}
            url={paper.runInstructions?.url}
            note={paper.runInstructions?.summary}
          />
          {paper.reproEntry?.note && (
            <EvidenceRow label="实验入口" status={paper.reproEntry.status} url={paper.reproEntry.url} note={paper.reproEntry.note} />
          )}
          <div className="text-xs text-ink-faint">
            {paper.suggestedSection
              ? <>建议先读：{paper.suggestedSection}；读完行动：{paper.suggestedNextStep}</>
              : <>联网结果暂无核验过的阅读建议；找到官方代码与推荐实验入口并核验后，即可应用复现首推规则。</>}
          </div>
          {isOnline && (!evidenceComplete || paper.reproEntry?.status === '已登记仓库') && <EvidenceForm paperId={paperId} />}
          {isOnline && evidenceComplete && (
            <p className="text-xs text-verify">
              {paper.reproEntry && VERIFIED_STATUSES.includes(paper.reproEntry.status)
                ? `证据已登记（${paper.officialCode?.note || '用户补充'}），复现资格就绪，当前排名已按核验分数计算。`
                : '仓库已登记（官方代码已核验）；补上运行说明链接与训练/评测命令后，该论文将获得复现首推资格。'}
            </p>
          )}
        </div>

        {features && (
          <div className="border-t border-ink/10 pt-4">
            <div className="text-xs font-semibold text-copper tracking-widest">与你的匹配过程</div>
            <ul className="mt-2 text-xs text-ink-soft space-y-1 leading-relaxed">
              <li>主题匹配 {Math.round(features.topic * 100)} 分（命中：{features.meta.topicMatched.join('、') || '无直接交集'}）</li>
              <li>
                难度匹配 {Math.round(features.difficulty * 100)} 分（论文难度 {features.meta.difficulty.paperDifficultyNorm.toFixed(2)}，你的目标难度
                {' '}{features.meta.difficulty.target.toFixed(2)}）
              </li>
              <li>官方代码 {features.code * 100} 分 · 运行说明 {features.run * 100} 分（未核验证据不加分）</li>
              <li>时效性 {features.recency * 100} 分（{features.meta.recency.label}，{paper.year} 年）</li>
            </ul>
            <button className="mt-3 text-sm text-copper hover:underline" onClick={() => openExplain('explain', paperId)}>
              查看完整打分与权重 →
            </button>
          </div>
        )}

        <div className="flex gap-2 pt-3 border-t border-ink/10 flex-wrap">
          {paperUrl && (
            <a className="px-5 py-2.5 rounded-full bg-ink text-paper text-sm hover:bg-ink/90 transition" href={paperUrl} target="_blank" rel="noreferrer">
              打开论文原文 ↗
            </a>
          )}
          {/* 备用入口：出版商 403/付费墙时仍可打开的公开链接（如 arXiv 预印本） */}
          {(paper.altUrls || []).map((u) => (
            <a key={u} className="px-5 py-2.5 rounded-full border border-ink/15 text-ink-soft text-sm hover:border-ink/40 transition" href={u} target="_blank" rel="noreferrer">
              {/arxiv\.org/.test(u) ? 'arXiv 预印本 ↗' : '备用链接 ↗'}
            </a>
          ))}
          {paper.officialCode.url && (
            <a className="px-5 py-2.5 rounded-full border border-copper/40 text-copper text-sm hover:bg-copper/10 transition" href={paper.officialCode.url} target="_blank" rel="noreferrer">
              官方仓库 ↗
            </a>
          )}
        </div>

        <PaperQA paper={paper} />
      </div>
    </div>
  )
}
