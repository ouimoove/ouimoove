// Builds Ati alone, for its Android app (ati-app/). The website keeps using
// vite.config.js, where Ati is one of two pages.
import { cp } from 'node:fs/promises'
import { defineConfig } from 'vite'

const OUT = 'ati-app/www'

export default defineConfig({
  publicDir: false,
  define: {
    'import.meta.env.VITE_APP_SITE': JSON.stringify('https://ati.ouimoove.app'),
    'import.meta.env.VITE_APP_SCHEME': JSON.stringify('com.ouimoove.ati'),
  },
  build: { outDir: OUT, emptyOutDir: true, rollupOptions: { input: 'ati/index.html' } },
  plugins: [{
    name: 'ati-app',
    enforce: 'post',
    generateBundle(_, bundle) { bundle['ati/index.html'].fileName = 'index.html' }, // the app opens /
    async closeBundle() {
      await cp('public/ati', `${OUT}/ati`, { recursive: true })
      await cp('public/ati-icon.svg', `${OUT}/ati-icon.svg`)
    },
  }],
})
