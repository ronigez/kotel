import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * בפיתוח Vite מגיש את הממשק ומעביר את בקשות ה-API לשרת.
 * בבנייה נוצרים קבצים סטטיים בלבד, שהשרת מגיש בעצמו. כל הגופנים והנכסים
 * נארזים פנימה, כך שאין שום טעינה ממקור חיצוני.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  envDir: '../..',
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
    sourcemap: false,
  },
});
