import React from 'react'
import { useApp } from '../lib/store.jsx'
import { ALL_PAPERS } from '../lib/agents.js'
import { STRATEGIES, FEATURE_LABELS } from '../lib/scoring.js'

const LEVEL_LABEL = { beginner: '初学', intermediate: '中级', advanced: '高级' }

// 用户画像与自进化面板：展示 Memory 内容、Skill 权重与系统下一步调整
export default function ProfilePanel({ onClose }) {
  const { state } = useApp()
  const { profile, task, feedbackEvents, session } = state

  const title = (id) => ALL_PAPERS.find((p) => p.id === id)?.title || id
  const favorites = profile.favoriteIds
  const reads = profile.readIds
  const skips = feedbackEvents.filter((e) => e.type === 'skip')
  const skipStats = {}
  for (const s of skips) skipStats[s.reason || '未填写原因'] = (skipStats[s.reason || '未填写原因'] || 0) + 1

  // 系统下一步如何调整（Memory + Skill 联动，可解释）
  const adjustments = []
  if (skips.some((s) => s.reason === '太难了' || s.reason === '数学太重'))
    adjustments.push('检测到你跳过了偏难论文：后续在探索策略下会继续强调难度匹配（当前权重 25%），并优先向你推荐入门级论文。')
  if (skips.some((s) => s.reason === '没有代码'))
    adjustments.push('检测到你跳过了没有代码的论文：建议切换到「本周复现」策略，代码与运行说明权重将提高一倍。')
  if (task.preferCode || task.officialCodeOnly)
    adjustments.push('你明确表达了代码偏好：当前策略排序中已体现；勾选「只看有官方代码」会成为硬过滤条件。')
  if (task.goalType === 'reproduce')
    adjustments.push('当前目标是「本周复现」：候选按官方代码、运行说明优先排序，首推均可在仓库中直接跑通。')
  const favTopics = [...new Set(favorites.flatMap((id) => ALL_PAPERS.find((p) => p.id === id)?.topics || []))]
  if (favTopics.length)
    adjustments.push(
      `收藏行为已记录（涉及主题：${favTopics.join('、')}）。收藏不会自动改变排序；在画像中确认把这些主题加入研究兴趣后，下一轮推荐的主题匹配将发生变化。`,
    )
  if (adjustments.length === 0) adjustments.push('暂无反馈记录。收藏、已读、跳过后，这里会展示系统如何调整推荐策略。')

  return (
    <div className="fixed inset-0 z-30 bg-ink/45 flex items-end sm:items-center justify-center p-0 sm:p-6" onClick={onClose}>
      <div
        className="bg-white w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl p-6 sm:p-8 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-ink">用户画像与自进化面板</h2>
            <p className="text-xs text-ink-faint mt-1">Memory（记住你）+ Skill（按目标选策略）的当前状态，全部存于浏览器本地</p>
          </div>
          <button className="text-ink-faint hover:text-ink text-2xl leading-none" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <section>
          <div className="text-xs font-semibold text-copper tracking-widest mb-1.5">长期画像</div>
          <div className="rounded-xl border border-ink/10 p-3 text-sm space-y-1.5">
            <div>
              研究兴趣：
              {profile.interests.length ? (
                <span className="ml-1 inline-flex flex-wrap gap-1">
                  {profile.interests.map((t) => (
                    <span key={t} className="px-2 py-0.5 rounded-full bg-paper-deep text-ink-soft border border-ink/10 text-xs">
                      {t}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-ink-faint ml-1">未设置</span>
              )}
            </div>
            <div>技术水平：{LEVEL_LABEL[profile.techLevel]}{profile.preferIntro ? '（希望推荐入门论文）' : ''}</div>
            <div>每周阅读时间：约 {profile.weeklyHours} 小时</div>
          </div>
        </section>

        <section className="grid sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-ink/10 p-3">
            <div className="text-xs font-semibold text-copper tracking-widest mb-1.5">已读（按 ID 过滤）{reads.length} 篇</div>
            <ul className="text-xs text-ink-soft space-y-1">
              {reads.length === 0 && <li className="text-ink-faint">暂无</li>}
              {reads.map((id) => (
                <li key={id} className="truncate" title={title(id)}>《{title(id)}》</li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-ink/10 p-3">
            <div className="text-xs font-semibold text-copper tracking-widest mb-1.5">收藏（记录行为）{favorites.length} 篇</div>
            <ul className="text-xs text-ink-soft space-y-1">
              {favorites.length === 0 && <li className="text-ink-faint">暂无</li>}
              {favorites.map((id) => (
                <li key={id} className="truncate" title={title(id)}>《{title(id)}》</li>
              ))}
            </ul>
          </div>
        </section>

        <section>
          <div className="text-xs font-semibold text-copper tracking-widest mb-1.5">跳过原因统计（仅影响本轮会话）</div>
          <div className="rounded-xl border border-ink/10 p-3 text-sm">
            {skips.length === 0 ? (
              <span className="text-ink-faint">本轮暂无跳过</span>
            ) : (
              Object.entries(skipStats).map(([r, c]) => (
                <div key={r} className="flex items-center gap-2">
                  <span className="w-24">{r}</span>
                  <div className="h-2 flex-1 bg-paper-deep rounded-full overflow-hidden">
                    <div className="h-full bg-copper rounded-full" style={{ width: `${(c / skips.length) * 100}%` }} />
                  </div>
                  <span className="text-xs text-ink-faint">{c} 次</span>
                </div>
              ))
            )}
          </div>
        </section>

        <section>
          <div className="text-xs font-semibold text-copper tracking-widest mb-1.5">推荐策略权重（Skill）· 当前「{STRATEGIES[task.goalType].name}」</div>
          <div className="rounded-xl border border-ink/10 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-paper-deep text-xs text-ink-faint">
                <tr>
                  <th className="text-left px-3 py-2">特征</th>
                  <th className="text-right px-3 py-2">探索方向</th>
                  <th className="text-right px-3 py-2">本周复现</th>
                </tr>
              </thead>
              <tbody>
                {Object.keys(FEATURE_LABELS).map((k) => (
                  <tr key={k} className="border-t border-ink/8">
                    <td className="px-3 py-2">{FEATURE_LABELS[k]}</td>
                    {Object.values(STRATEGIES).map((s) => (
                      <td
                        key={s.key}
                        className={`px-3 py-2 text-right font-mono text-xs ${task.goalType === s.key ? 'font-bold text-copper bg-copper/10' : ''}`}
                      >
                        {(s.weights[k] * 100).toFixed(0)}%
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <div className="text-xs font-semibold text-copper tracking-widest mb-1.5">系统下一步如何调整推荐</div>
          <ul className="rounded-xl border border-verify/25 bg-verify/8 p-3 text-sm text-verify space-y-1.5 list-disc list-inside">
            {adjustments.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </section>

        <section className="text-xs text-ink-faint">
          反馈事件 {feedbackEvents.length} 条（事件 ID 去重，撤销后从剩余事件重算）· 推荐轮次：第 {session.lastRound?.round || 1} 轮 · 刷新页面状态可恢复
        </section>
      </div>
    </div>
  )
}
