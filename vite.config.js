import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
// base: './' uses relative asset paths — works for both:
//   • Vercel deployments at the site root
//   • local Vite dev/preview servers
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  base: './',
})
