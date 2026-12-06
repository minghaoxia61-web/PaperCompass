// 用项目现有导出逻辑重新生成 NewsReX-demo.json（重算 checksum，内容不变）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serializeProject } from '../src/lib/projectBackup.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const file = path.resolve(__dirname, '..', 'eval', 'NewsReX-demo.json')

const backup = JSON.parse(fs.readFileSync(file, 'utf8'))
if (backup.format !== 'papercompass-project' || backup.version !== 1) throw new Error('非预期的备份格式')

// project 内容保持不变（含 altUrls 编辑），仅用导出同款逻辑重算 checksum
const out = serializeProject(backup.project, null)
fs.writeFileSync(file, out, 'utf8')

// 自校验：走导入同款读取逻辑
const { readProjectBackup } = await import('../src/lib/projectBackup.js')
const restored = readProjectBackup(out)
console.log('checksum 重算完成；导入校验通过：name =', restored.name, '| sessionPapers =', restored.sessionPapers.length)
