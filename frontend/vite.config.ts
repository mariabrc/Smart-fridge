import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3000,
    proxy: {
      '/inventar':    { target: 'http://127.0.0.1:5001', changeOrigin: true },
      '/istoric':     { target: 'http://127.0.0.1:5001', changeOrigin: true },
      '/update':      { target: 'http://127.0.0.1:5001', changeOrigin: true },
      '/shopping':    { target: 'http://127.0.0.1:5001', changeOrigin: true },
      '/retete':      { target: 'http://127.0.0.1:5001', changeOrigin: true },
      '/camera':      { target: 'http://127.0.0.1:5001', changeOrigin: true },
      '/admin':       { target: 'http://127.0.0.1:5001', changeOrigin: true },
      '/video_feed':  { target: 'http://127.0.0.1:5001', changeOrigin: true, selfHandleResponse: false },
      '/events':      { target: 'http://127.0.0.1:5001', changeOrigin: true, selfHandleResponse: false },
      '/api':         { target: 'http://127.0.0.1:5001', changeOrigin: true },
    }
  }
})
