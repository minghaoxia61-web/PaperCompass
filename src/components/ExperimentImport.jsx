import React, {useMemo, useState} from 'react'
import {classifyExperimentRows, readExperimentTable} from '../lib/readExperimentTable.js'
import {publishedRows} from '../lib/experimentSamples.js'
import {recordedSettings} from '../lib/experimentChecks.js'

export default function ExperimentImport({papers, onSave}) {
  const [selectedId, setSelectedId] = useState('')
  const [url, setUrl] = useState('')
  const [location, setLocation] = useState('')
  const [table, setTable] = useState('')
  const [message, setMessage] = useState('')
  const paper = papers.find(item => item.id === selectedId) || papers[0]
  const parsed = useMemo(() => {
    if (!table.trim()) return {rows:[]}
    try { return {rows:readExperimentTable(table)} }
    catch (error) { return {rows:[], error:error.message} }
  }, [table])
  const preview = useMemo(() => {
    if (!paper || !parsed.rows.length) return []
    const rows = parsed.rows.map(row => ({
      ...row, url:url.trim(), location:[location.trim(), row.setting].filter(Boolean).join(' · '),
    }))
    return classifyExperimentRows(rows, [...publishedRows(paper), ...(paper.experimentRows || [])])
  }, [paper, parsed, url, location])
  const additions = preview.filter(item => item.status === '待导入')

  function submit(event) {
    event.preventDefault()
    if (!paper || !location.trim() || !additions.length) return
    onSave(paper.id, additions.map(item => item.row))
    const skipped = preview.length - additions.length
    setMessage('已导入 '+additions.length+' 条实验结果。'+(skipped ? '已跳过 '+skipped+' 条重复结果。' : ''))
    setTable('')
  }

  return <details><summary>从 Markdown 表格导入</summary>
    <form className="grid gap-2 py-2" onSubmit={submit} onChange={() => setMessage('')}>
      <select aria-label="导入至论文" value={paper?.id || ''} onChange={event => setSelectedId(event.target.value)}>
        {papers.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
      </select>
      <input type="url" pattern="https?://.+" required placeholder="原文链接" aria-label="导入来源链接"
        value={url} onChange={event => setUrl(event.target.value)}/>
      <input required placeholder="原文表号或小节" aria-label="原文位置" value={location}
        onChange={event => setLocation(event.target.value)}/>
      <textarea required aria-label="原文实验表格" placeholder="| Dataset | Model | NDCG@10 |"
        value={table} onChange={event => setTable(event.target.value)}/>
      {parsed.error && <p role="alert">{parsed.error}</p>}
      {preview.length > 0 && <>
        <p role="status">识别到 {preview.length} 条结果，待导入 {additions.length} 条。</p>
        <div className="max-h-64 overflow-auto">
          <table aria-label="实验导入预览" className="w-full text-left text-xs">
            <thead><tr>{['数据集与条件','原文位置','指标','报告值','状态'].map(label => <th key={label} className="p-1">{label}</th>)}</tr></thead>
            <tbody>{preview.map(({row,status}, index) => <tr key={index} className="border-t border-ink/10">
              <td className="p-1">{row.dataset}<small className="block">{[row.version,row.split,row.protocol,
                ...recordedSettings(row).map(([key,label]) => label+' '+row[key])].filter(Boolean).join(' · ')}</small></td>
              <td className="p-1">{row.location}</td><td className="p-1">{row.metric}</td>
              <td className="p-1">{row.value}</td><td className="p-1 whitespace-nowrap">{status}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </>}
      <button disabled={!additions.length || !location.trim()} className="border rounded p-1 disabled:opacity-40">导入实验行</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>
}
