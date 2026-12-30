import react from '@vitejs/plugin-react'

// A local fallback would send requests to each visitor's own computer.
if (process.env.VERCEL === '1') {
  const base = process.env.VITE_BASE_URL
  if (!URL.canParse(base) || !base.startsWith('https://') || new URL(base).origin !== base) {
    throw new Error('Set VITE_BASE_URL to the HTTPS backend origin without a path or trailing slash.')
  }
  if (!process.env.VITE_CLERK_PUBLISHABLE_KEY?.trim()) {
    throw new Error('Set VITE_CLERK_PUBLISHABLE_KEY in Vercel before building.')
  }
}
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react()
  ],
  worker: { format: 'es' },
})
