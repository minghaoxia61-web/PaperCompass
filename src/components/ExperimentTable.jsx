import React, { useState } from 'react'
import { useApp } from '../lib/store.jsx'
import { experimentFields, experimentSettings, recordedSettings, compareConditions, comparisonRows } from '../lib/experimentChecks.js'
import ExperimentImport from './ExperimentImport.jsx'
import { publishedRows, examplePapers } from '../lib/experimentSamples.js'
import { downloadMarkdown, experimentComparisonReport, reportFilename } from '../lib/replicationReport.js'

const rowFields = {...experimentFields, value:'报告数值', location:'表号、行名或实验设置', url:'原文链接'}

function ExperimentForm({papers, row, onSave, onCancel}) {
  function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    const values = {}
    for (const key of Object.keys(rowFields)) {
      const input = form.elements.namedItem(key)
      values[key] = input.value.trim()
      if (input.required && !values[key]) {
        input.setCustomValidity('请填写'+rowFields[key])
        input.reportValidity()
        return
      }
      if (key==='value' && !Number.isFinite(Number(values[key]))) {
        input.setCustomValidity('请填写有限的报告数值')
        input.reportValidity()
        return
      }
    }
    for (const key of Object.keys(experimentSettings)) values[key] = form.elements.namedItem(key).value.trim()
    onSave(row ? row.paperId : form.elements.paperId.value, values)
    if (!row) form.reset()
  }
  return <form onSubmit={submit} aria-label={row ? '修订实验行' : '登记实验行'}
    className="my-3 grid gap-2 sm:grid-cols-2">
    {!row && <label>所属论文<select name="paperId" className="w-full">
      {papers.map(p => <option value={p.id} key={p.id}>{p.title}</option>)}
    </select></label>}
    {Object.entries(rowFields).map(([key,label]) => <label key={key}>{label}
      <input className="w-full border rounded p-1" name={key} defaultValue={row?.[key] ?? ''}
        required={!['version','split','protocol'].includes(key)} autoFocus={Boolean(row) && key==='dataset'}
        onInput={event => event.target.setCustomValidity('')}
        type={key==='url' ? 'url' : 'text'} inputMode={key==='value' ? 'decimal' : undefined}
        pattern={key==='url' ? 'https?://.+' : key==='value' ? '[+\\-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+\\-]?[0-9]+)?' : undefined}/>
    </label>)}
    <details className="sm:col-span-2" open={recordedSettings(row).length > 0 || undefined}>
      <summary>随机种子与消融设置</summary>
      <div className="grid gap-2 py-2 sm:grid-cols-2">{Object.entries(experimentSettings).map(([key,label]) =>
        <label key={key}>{label}<input className="w-full border rounded p-1" name={key} defaultValue={row?.[key] ?? ''}/></label>
      )}</div>
    </details>
    <div className="flex items-center gap-3">
      <button className="rounded bg-ink text-paper p-2">{row ? '保存修订' : '保存实验行'}</button>
      {row && <button type="button" className="underline" onClick={onCancel}>取消修订</button>}
    </div>
  </form>
}

export default function ExperimentTable({ papers, demo = false }) {
  const {dispatch} = useApp()
  const [chosen,setChosen] = useState([])
  const [editing,setEditing] = useState(null)
  const editButton = React.useRef(null)
  const rows = (demo ? examplePapers : papers).flatMap(p => [
    ...publishedRows(p).map(row => ({...row, paperTitle:p.title})), ...(p.experimentRows || []).map(r => ({...r,title:p.title,paperId:p.id,editable:true}))]
  )
  const pair = rows.filter(r => chosen.includes(r.id))
  function saveRows(paperId, rows) {
    const entries = rows.map(row => ({
      ...row,
      id: globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random(),
    }))
    dispatch({ type: 'ADD_EXPERIMENT_ROWS', paperId, rows: entries })
  }

  function closeEditor() {
    setEditing(null)
    editButton.current?.focus()
  }
  return <section className="my-4 space-y-3 text-sm">
    <h3 className="font-bold">{demo ? '公开论文示例 · 三篇六组结果' : '跨论文实验对照表'}</h3>
    {rows.length > 0 && <><p className="text-xs text-ink-soft">勾选两行核对评测条件，点击报告值查看来源。</p>
    <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr>
      {['选择','论文与实验',...Object.values(experimentFields),'报告值'].map(v=><th className="p-2" key={v}>{v}</th>)}
    </tr></thead><tbody>{rows.map(r=><React.Fragment key={r.id}><tr className="border-t border-ink/10">
      <td><input type="checkbox" aria-label={r.title+' '+r.location+' '+r.dataset} checked={chosen.includes(r.id)}
        disabled={!chosen.includes(r.id) && pair.length===2} onChange={()=>setChosen([...pair.filter(x=>x.id!==r.id).map(x=>x.id),...(chosen.includes(r.id)?[]:[r.id])])}/></td>
      <td className="p-2">{r.title}<small className="block">{r.location}</small>
        {recordedSettings(r).map(([key,label]) => <small className="block" key={key}>{label} {r[key]}</small>)}
        {r.editable && <button type="button" className="mt-1 text-copper underline" aria-expanded={editing===r.id}
          onClick={event => {editButton.current=event.currentTarget; setEditing(r.id)}}>修订</button>}
      </td>
      {Object.keys(experimentFields).map(k=><td className="p-2" key={k}>{r[k] || '待核对'}</td>)}
      <td><a className="text-copper underline" href={r.url} target="_blank" rel="noreferrer">{r.value} ↗</a></td>
    </tr>{r.editable && editing===r.id && <tr><td colSpan={3+Object.keys(experimentFields).length} className="bg-paper-deep px-3">
      <ExperimentForm row={r} onCancel={closeEditor} onSave={(paperId,changes) => {
        dispatch({type:'UPDATE_EXPERIMENT_ROW', paperId, rowId:r.id, changes})
        closeEditor()
      }}/>
    </td></tr>}</React.Fragment>)}</tbody></table></div></>}
    {pair.length===2 && <div className="bg-paper-deep rounded p-3 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p role="status" className="font-semibold">{compareConditions(...pair)}</p>
        <button type="button" className="text-xs text-copper underline" onClick={() =>
          downloadMarkdown(reportFilename(pair.map(r => r.title).join(' 与 '), '实验对照'), experimentComparisonReport(...pair))
        }>导出所选对照（Markdown）</button>
      </div>
      {comparisonRows(...pair).some(r=>r.status!=='一致') && <div className="overflow-x-auto">
        <table className="w-full text-left text-xs"><caption className="sr-only">所选实验的条件差异</caption>
          <thead><tr><th className="p-2">条件</th>{pair.map(r=><th key={r.id} className="p-2">{r.title}<small className="block">{r.location} · {r.dataset}</small></th>)}</tr></thead>
          <tbody>{comparisonRows(...pair).filter(r=>r.status!=='一致').map(r=><tr key={r.key} className="border-t border-ink/15">
            <th scope="row" className="p-2">{r.label} · {r.status}</th><td className="p-2">{r.left || '未登记'}</td><td className="p-2">{r.right || '未登记'}</td>
          </tr>)}</tbody>
        </table></div>}
    </div>}
    {!demo && <details open={!rows.length}><summary>从原文登记一行实验</summary>
      <ExperimentForm papers={papers} onSave={(paperId,row) => saveRows(paperId,[row])}/>
    </details>}
    {!demo && <ExperimentImport papers={papers} onSave={saveRows}/>}
  </section>
}
