// 一键并行启动：大模型解析代理服务（:8787）+ Vite 前端开发服务（:5173）
// Ctrl+C 同时退出。LLM 配置见项目根目录 .env（参考 .env.example）。
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')

function prefixLines(tag, stream, buf = '') {
  return (chunk) => {
    buf += chunk.toString()
    const lines = buf.split(/\r?\n/)
    buf = lines.pop()
    for (const line of lines) {
      if (line.trim()) stream.write(`  [${tag}] ${line}\n`)
    }
    return buf
  }
}

const children = []
function run(name, cmd, args) {
  const child = spawn(cmd, args, { cwd: root, env: process.env, shell: false })
  let outBuf = ''
  let errBuf = ''
  child.stdout.on('data', (c) => {
    outBuf = prefixLines(name, process.stdout, outBuf)(c)
  })
  child.stderr.on('data', (c) => {
    errBuf = prefixLines(name, process.stderr, errBuf)(c)
  })
  child.on('exit', (code) => {
    if (code !== null && code !== 0 && !stopping) {
      console.error(`[${name}] 进程异常退出（code=${code}）`)
      stopAll(code || 1)
    }
  })
  children.push(child)
  return child
}

let stopping = false
function stopAll(code = 0) {
  if (stopping) return
  stopping = true
  for (const c of children) {
    try {
      c.kill()
    } catch {
      /* ignore */
    }
  }
  process.exit(code)
}

process.on('SIGINT', () => stopAll(0))
process.on('SIGTERM', () => stopAll(0))

console.log('PaperCompass dev：启动解析服务与前端…')
run('server', process.execPath, [path.join(root, 'server', 'index.mjs')])
run('vite', process.execPath, [viteBin])
