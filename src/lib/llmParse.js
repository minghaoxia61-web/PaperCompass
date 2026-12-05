// PaperCompass 阶段二：解析 Agent 升级
// 大模型优先（走本地 /api/parse 代理），失败/超时/无 key 时立即回退规则版。
// 输出结构与规则版 runParsingAgent / runFeedbackParsingAgent 完全一致，并附带 source 徽章信息。
// 性能预算：LLM 通路 6.5s 超时，保证首推整体 ≤8s；规则回退 <50ms，重排 ≤300ms 不受影响。
import {buildSearchPlan} from './searchPlan.js'
import { TOPIC_TAGS, runParsingAgent, runFeedbackParsingAgent, ALL_PAPERS } from './agents.js'
import { STRATEGIES } from './scoring.js'

const PARSE_TIMEOUT_MS = 6500

// 与服务端一致的枚举白名单（双保险：即使未经服务端校验也不落库）
const TECH_LEVELS = ['beginner', 'intermediate', 'advanced']
const GOAL_TYPES = ['explore', 'reproduce']

function normalizeTitle(s) {
  return (s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim()
}

async function callParseAPI(payload) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), PARSE_TIMEOUT_MS)
  try {
    const res = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error(`http_${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

// 客户端兜底：已读论文标题匹配内置库（与服务端 matchReadTitles 同规则）
function matchTitlesClientSide(titles) {
  const ids = []
  const unmatched = []
  for (const q of titles || []) {
    const nq = normalizeTitle(q)
    if (!nq) continue
    const hit = ALL_PAPERS.find((p) => {
      const np = normalizeTitle(p.title)
      return np.includes(nq) || (nq.includes(np) && np.length >= 10)
    })
    if (hit) {
      if (!ids.includes(hit.id)) ids.push(hit.id)
    } else {
      unmatched.push(q)
    }
  }
  return { ids, unmatched }
}

// 大模型结果 → 与规则版相同结构的解析结果（纯函数，便于测试）
export function mergeProfileLLM(llm, { text, options = {}, currentProfile = null }) {
  const base = runParsingAgent({ text, options, currentProfile })
  if (!llm || !llm.valid || !llm.data) {
    return { ...base, source: 'rules', sourceReason: llm?.reason || 'unavailable' }
  }
  const d = llm.data
  const llmInterests = (d.interests || []).filter((t) => TOPIC_TAGS.includes(t))
  const interests = [...new Set([...llmInterests, ...(options.interests || [])])]
  const readLlm = matchTitlesClientSide(d.readPaperTitles || [])
  const readPaperIds = [...new Set([...readLlm.ids, ...(d.readIds || []), ...base.output.readPaperIds])]
  const unmatchedTitles = [...new Set([...readLlm.unmatched, ...(d.unmatchedTitles || []), ...base.output.unmatchedTitles])]

  const profile = {
    interests: interests.length ? interests : currentProfile?.interests || [],
    techLevel: TECH_LEVELS.includes(d.techLevel) ? d.techLevel : base.output.profile.techLevel,
    preferIntro: typeof d.preferIntro === 'boolean' ? d.preferIntro : base.output.profile.preferIntro,
    weeklyHours: [3, 5, 10].includes(Number(d.weeklyHours)) ? Number(d.weeklyHours) : options.weeklyHours || currentProfile?.weeklyHours || 5,
    readIds: [...new Set([...(currentProfile?.readIds || []), ...readPaperIds])],
    favoriteIds: currentProfile?.favoriteIds || [],
  }
  const task = {
    goalType: GOAL_TYPES.includes(d.goalType) ? d.goalType : base.output.task.goalType,
    text,
    // 硬条件取并集：模型或手动任一开启即开启
    officialCodeOnly: typeof d.officialCodeOnly === 'boolean' ? d.officialCodeOnly || base.output.task.officialCodeOnly : base.output.task.officialCodeOnly,
    preferCode: typeof d.preferCode === 'boolean' ? d.preferCode || base.output.task.preferCode : base.output.task.preferCode,
    // 联网检索：模型结果优先，回退规则版；手动无法直接指定检索词
    searchQuery: typeof d.searchQuery === 'string' && d.searchQuery.trim() ? d.searchQuery.trim() : base.output.task.searchQuery || null,
    // 补充查询与目标数据集：同样模型优先、规则回退；服务端已校验（与主查询相同/为空 → null）
    supplementalQuery: typeof d.supplementalQuery === 'string' && d.supplementalQuery.trim() ? d.supplementalQuery.trim() : base.output.task.supplementalQuery || null,
    dataset: typeof d.dataset === 'string' && d.dataset.trim() ? d.dataset.trim() : base.output.task.dataset || null,
    yearFrom: Number.isInteger(d.yearFrom) ? d.yearFrom : base.output.task.yearFrom || null,
  }
  const plan = buildSearchPlan({text,primary:task.searchQuery,secondary:d.supplementalQuery,dataset:task.dataset})
  task.searchQuery=plan.primary
  task.supplementalQuery=plan.secondary

  const notes = [
    '解析来源：大模型（结构化需求解析）',
    ...(d.notes || []),
    interests.length ? `识别研究兴趣：${interests.join('、')}` : '未识别出研究兴趣，使用手动选项或默认',
    `技术水平：${{ beginner: '初学', intermediate: '中级', advanced: '高级' }[profile.techLevel]}${profile.preferIntro ? '（希望推荐入门论文）' : ''}`,
    `当前目标：${STRATEGIES[task.goalType].name}${task.officialCodeOnly ? '｜硬条件：只看有官方代码的论文' : ''}${task.preferCode ? '｜软偏好：优先有代码' : ''}`,
    task.searchQuery ? `联网检索：主查询「${task.searchQuery}」${task.supplementalQuery ? `＋补充查询「${task.supplementalQuery}」（合并去重）` : ''}` : null,
    task.dataset ? `目标数据集：${task.dataset}（证据按数据集绑定核对）` : null,
    readPaperIds.length ? `识别已读论文 ${readPaperIds.length} 篇（将按 ID 过滤）` : null,
    unmatchedTitles.length ? `以下名称未匹配到内置论文库，保留原文待确认：${unmatchedTitles.join('、')}` : null,
  ].filter(Boolean)

  return {
    agent: '需求与反馈解析 Agent',
    output: { profile, task, readPaperIds, unmatchedTitles, evidence: base.output.evidence },
    notes,
    source: 'llm',
    sourceModel: llm.model || null,
  }
}

// 反馈解析合并（纯函数）
export function mergeFeedbackLLM(llm, { text, currentTask }) {
  const base = runFeedbackParsingAgent({ text, currentTask })
  if (!llm || !llm.valid || !llm.data) {
    return { ...base, source: 'rules', sourceReason: llm?.reason || 'unavailable' }
  }
  const d = llm.data
  const task = { ...currentTask, text }
  if (GOAL_TYPES.includes(d.goalType)) task.goalType = d.goalType
  if (typeof d.officialCodeOnly === 'boolean') task.officialCodeOnly = d.officialCodeOnly
  if (typeof d.preferCode === 'boolean') task.preferCode = d.preferCode
  if (typeof d.searchQuery === 'string' && d.searchQuery.trim()) task.searchQuery = d.searchQuery.trim()
  if (Number.isInteger(d.yearFrom)) task.yearFrom = d.yearFrom
  // scope：模型明确给出优先；否则按检索词/年份是否变化推断
  const scope = d.scope === 'topic' || d.scope === 'goal'
    ? d.scope
    : (task.searchQuery !== currentTask.searchQuery || task.yearFrom !== currentTask.yearFrom) && task.searchQuery
      ? 'topic'
      : 'goal'

  const notes = [
    '本轮反馈解析来源：大模型',
    ...(d.notes || []),
    task.goalType !== currentTask.goalType ? `目标切换为「${STRATEGIES[task.goalType].name}」` : null,
    task.officialCodeOnly && !currentTask.officialCodeOnly ? '启用硬过滤：只看有官方代码的论文' : null,
    task.preferCode && !currentTask.preferCode ? '软偏好：优先有官方代码与运行说明' : null,
    scope === 'topic' && task.searchQuery ? `主题/年份范围变化，将用检索词「${task.searchQuery}」重新联网检索` : null,
  ].filter(Boolean)

  return { agent: '需求与反馈解析 Agent', output: { task, scope }, notes, source: 'llm' }
}

// 入口：首次输入解析（异步）
export async function parseProfile({ text, options, currentProfile = null }) {
  let llm = null
  try {
    const res = await callParseAPI({ mode: 'profile', text, options, currentProfile })
    if (res && res.ok) llm = { valid: true, data: res.data, model: res.model }
    else llm = { valid: false, reason: res?.reason || 'server_rejected' }
  } catch (e) {
    llm = { valid: false, reason: e.name === 'AbortError' ? 'timeout' : 'unreachable' }
  }
  return mergeProfileLLM(llm, { text, options, currentProfile })
}

// 入口：本轮反馈解析（异步）
export async function parseFeedback({ text, currentTask }) {
  let llm = null
  try {
    const res = await callParseAPI({ mode: 'feedback', text, currentTask })
    if (res && res.ok) llm = { valid: true, data: res.data, model: res.model }
    else llm = { valid: false, reason: res?.reason || 'server_rejected' }
  } catch (e) {
    llm = { valid: false, reason: e.name === 'AbortError' ? 'timeout' : 'unreachable' }
  }
  return mergeFeedbackLLM(llm, { text, currentTask })
}

const REASON_LABEL = {
  no_api_key: '未配置大模型',
  llm_timeout: '大模型超时',
  timeout: '解析超时',
  unreachable: '解析服务不可达',
  invalid_output: '大模型输出无效',
  server_rejected: '解析服务拒绝',
  bad_json: '请求格式错误',
}

export function sourceBadge(parseResult) {
  if (!parseResult) return null
  if (parseResult.source === 'llm') return { label: '大模型', tone: 'good', title: '本次解析由大模型完成（服务端代理，输出经严格 JSON 校验）' }
  const reason = REASON_LABEL[parseResult.sourceReason] || '大模型不可用'
  return { label: '规则回退', tone: 'warn', title: `已回退到规则解析：${reason}。排序与体验不受影响。` }
}
