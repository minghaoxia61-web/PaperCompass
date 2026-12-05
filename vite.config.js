import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // 阶段二：解析请求代理到本地大模型代理服务（npm run server / npm run dev 已包含）
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
})
