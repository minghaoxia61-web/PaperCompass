const format = 'papercompass-project'
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const strings = list => Array.isArray(list) && list.every(s => typeof s === 'string')

// Detect accidental edits or truncation independently of JSON pretty-printing.
function checksum(project) {
  const json=JSON.stringify(project)
  let hash=2166136261
  for(let i=0;i<json.length;i++) hash=Math.imul(hash ^ json.charCodeAt(i),16777619)
  return (hash>>>0).toString(16).padStart(8,'0')
}

export function serializeProject(project,builtInPapers) {
  const snapshot={...project,sessionPapers:project.sessionPapers ?? builtInPapers}
  return JSON.stringify({format,version:1,checksum:checksum(snapshot),project:snapshot},null,2)
}

export function readProjectBackup(text) {
  let backup
  try { backup=JSON.parse(text.replace(/^\uFEFF/,'')) }
  catch { throw Error('无法读取 JSON，请选择完整的课题备份文件。') }
  if(backup?.format!==format) throw Error('请选择文献台导出的课题备份。')
  if(backup.version!==1) throw Error('当前版本尚不能读取此备份格式。')
  const p=backup.project
  if(!object(p) || backup.checksum!==checksum(p)) throw Error('备份完整性检查失败，请重新导出。')
  const profile=p.profile
  if(typeof p.name!=='string' || !p.name.trim() || !Number.isFinite(p.savedAt) ||
     !['explore','reproduce'].includes(p.task?.goalType) || !object(profile) ||
     ![profile.interests,profile.readIds,profile.favoriteIds].every(strings) ||
     !Array.isArray(p.feedbackEvents) || !p.feedbackEvents.every(object) ||
     !Array.isArray(p.sessionPapers) || !p.sessionPapers.every(paper=>object(paper) &&
       typeof paper.id==='string' && typeof paper.title==='string' && strings(paper.topics)) ||
     !object(p.notes ?? {}) || !object(p.replications ?? {})) throw Error('备份缺少课题、论文或阅读进度数据。')
  return {...p,notes:p.notes ?? {},replications:p.replications ?? {}}
}

export function restoredProject(project,existing,id) {
  const taken=new Set(existing.map(p=>p.name))
  let name=project.name
  for(let copy=1;taken.has(name);copy++) name=project.name+'（恢复 '+copy+'）'
  return {...project,id,name}
}
