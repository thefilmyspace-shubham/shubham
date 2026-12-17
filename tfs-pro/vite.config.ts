import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// MediaPipe's WebAssembly (AI person cutout) is served from /mediapipe/, straight from node_modules,
// so the app works offline and the 9 MB file is not kept in git.
const MP_DIR = fileURLToPath(new URL('./node_modules/@mediapipe/tasks-vision/wasm', import.meta.url));
const MP_FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];
function mediapipe(): Plugin {
  return {
    name: 'tfs-mediapipe',
    configureServer(server) {
      server.middlewares.use('/mediapipe/', (req, res, next) => {
        const name = (req.url ?? '').replace(/^\//, '').split('?')[0];
        if (!MP_FILES.includes(name)) return next();
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(join(MP_DIR, name)));
      });
    },
    generateBundle() {
      for (const name of MP_FILES) this.emitFile({ type: 'asset', fileName: `mediapipe/${name}`, source: readFileSync(join(MP_DIR, name)) });
    },
  };
}

// ONNX Runtime (3D Photo depth model) finds its WebAssembly next to itself; pre-bundling would break that path.
// Tauri expects a fixed port and no screen clearing so Rust errors stay visible.
export default defineConfig({
  plugins: [react(), mediapipe()],
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: { target: 'es2022', sourcemap: false },
});
