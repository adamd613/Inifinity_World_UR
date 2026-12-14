import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const SERVER = `http://localhost:${process.env.IW_SERVER_PORT || 8787}`

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    proxy: {
      '/api': SERVER,
      '/generated': SERVER,
    },
  },
})
