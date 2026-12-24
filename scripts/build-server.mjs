import esbuild from 'esbuild';
import path from 'node:path';
import fs from 'node:fs';

const outDir = path.resolve('build-server');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

console.log('[build-server] Bundling server/api.mjs into build-server/api.cjs...');

try {
  await esbuild.build({
    entryPoints: ['server/api.mjs'],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    outfile: 'build-server/api.cjs',
    banner: {
      js: `// Spatial Room Studio Standalone Node Backend\nconst import_meta_url = require('url').pathToFileURL(__filename).href;`,
    },
    define: {
      'import.meta.url': 'import_meta_url',
      'process.env.NODE_ENV': '"production"',
    },
    sourcemap: false,
    minify: false,
    logLevel: 'info',
  });

  const outStats = fs.statSync('build-server/api.cjs');
  console.log(`✓ [build-server] Standalone backend bundled successfully: build-server/api.cjs (${(outStats.size / 1024 / 1024).toFixed(2)} MB)`);
} catch (err) {
  console.error('✗ [build-server] Build failed:', err);
  process.exit(1);
}
