import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      // Syncs compiled pure HTML/CSS/JS into dist/index.html AND root index.html + /assets
      // so GitHub Pages ("Deploy from branch: main / root") works directly with zero build step.
      {
        name: 'sync-static-github-pages-bundle',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const rootDir = __dirname;
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distSrcAssets = path.resolve(distDir, 'src/assets');
          const publicAistudioDir = path.resolve(rootDir, 'public/assets/aistudio');
          const distAistudioDir = path.resolve(distDir, 'assets/aistudio');
          const distAppEntry = path.resolve(distDir, 'app-entry.html');
          const distIndexHtml = path.resolve(distDir, 'index.html');
          const rootIndexHtml = path.resolve(rootDir, 'index.html');
          const distAssetsDir = path.resolve(distDir, 'assets');
          const rootAssetsDir = path.resolve(rootDir, 'assets');

          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distSrcAssets, {recursive: true, force: true});
          }

          if (fs.existsSync(distDir) && fs.existsSync(publicAistudioDir)) {
            fs.mkdirSync(distAistudioDir, {recursive: true});
            fs.cpSync(publicAistudioDir, distAistudioDir, {recursive: true, force: true});
          }

          if (fs.existsSync(distAppEntry)) {
            fs.copyFileSync(distAppEntry, distIndexHtml);
            fs.copyFileSync(distAppEntry, rootIndexHtml);
            fs.rmSync(distAppEntry, {force: true});
          }

          if (fs.existsSync(distAssetsDir)) {
            fs.rmSync(rootAssetsDir, {recursive: true, force: true});
            fs.cpSync(distAssetsDir, rootAssetsDir, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        input: path.resolve(__dirname, 'app-entry.html'),
        output: {
          entryFileNames: 'assets/tahasin-app.js',
          chunkFileNames: 'assets/[name].js',
          assetFileNames: (assetInfo) => {
            const firstName = assetInfo.names?.[0] || '';
            if (firstName.endsWith('.css')) {
              return 'assets/tahasin-app.css';
            }
            return 'assets/[name][extname]';
          },
        },
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
