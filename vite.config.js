import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/summer-paddy/',
  server: { host: true },
  build: {
    chunkSizeWarningLimit: 800,   // three.js 本身约 690 kB
    rollupOptions: {
      output: {
        // 第三方库单独打包：并行下载，项目代码改动后浏览器还能用缓存里的库
        manualChunks: {
          three: ['three'],
          react: ['react', 'react-dom', '@react-three/fiber'],
          postfx: ['postprocessing', '@react-three/postprocessing'],
        },
      },
    },
  },
});
