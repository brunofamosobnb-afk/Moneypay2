import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Prevents Vite 8's @vite/client from opening a WebSocket on port 24678
      // or throwing SendBeforeConnectError in middlewareMode when HMR is disabled.
      {
        name: 'disable-vite-client-ws-when-hmr-off',
        apply: 'serve',
        transform(code: string, id: string) {
          if (process.env.ENABLE_HMR === 'true') {
            return null;
          }
          if (
            id.includes('vite/dist/client/client.mjs') ||
            id.endsWith('/@vite/client')
          ) {
            const patched = code
              .replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* WebSocket HMR disabled in preview */',
              )
              .replace(
                'else throw new SendBeforeConnectError("send was called before connect");',
                'else return;',
              );
            if (patched !== code) {
              return {code: patched, map: null};
            }
          }
          return null;
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      hmr: process.env.ENABLE_HMR === 'true',
      ws: process.env.ENABLE_HMR === 'true' ? {} : false,
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
