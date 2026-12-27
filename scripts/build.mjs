import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { createManifest, readPackageVersion } from './manifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const version = readPackageVersion(rootDir);

const args = process.argv.slice(2);
const targetArg = args.find((a) => a.startsWith('--target='));
const shouldZip = args.includes('--zip');
const targets = targetArg ? [targetArg.split('=')[1]] : ['chrome', 'firefox'];

const ICON_FILES = ['icon-16.png', 'icon-48.png', 'icon-128.png'];

function copyExtensionAssets(outDir) {
  const assetsOut = path.join(outDir, 'assets');
  fs.mkdirSync(assetsOut, { recursive: true });
  for (const file of ICON_FILES) {
    const src = path.join(rootDir, 'assets', file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(assetsOut, file));
    }
  }
}

async function buildPages(outDir) {
  await build({
    configFile: false,
    root: path.join(rootDir, 'src/pages'),
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(version),
    },
    esbuild: {
      jsx: 'automatic',
      jsxImportSource: 'preact',
    },
    build: {
      outDir,
      emptyOutDir: true,
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        input: {
          popup: path.join(rootDir, 'src/pages/popup.html'),
          dashboard: path.join(rootDir, 'src/pages/dashboard.html'),
          options: path.join(rootDir, 'src/pages/options.html'),
        },
        output: {
          entryFileNames: 'pages/[name].js',
          chunkFileNames: 'chunks/[name]-[hash].js',
          assetFileNames: 'chunks/[name]-[hash][extname]',
        },
      },
    },
    logLevel: 'warn',
  });
}

async function buildSingleScript(entryPath, fileName, outDir) {
  await build({
    configFile: false,
    root: rootDir,
    define: {
      __APP_VERSION__: JSON.stringify(version),
    },
    esbuild: {
      jsx: 'automatic',
      jsxImportSource: 'preact',
    },
    build: {
      outDir,
      emptyOutDir: false,
      sourcemap: false,
      target: 'es2022',
      cssCodeSplit: false,
      lib: {
        entry: entryPath,
        name: fileName.replace(/\W+/g, '_'),
        formats: ['iife'],
        fileName: () => fileName,
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    logLevel: 'warn',
  });
}

function zipDir(dirPath, zipPath) {
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  execFileSync('zip', ['-rq', zipPath, '.'], { cwd: dirPath });
}

function createSourceZip(zipPath) {
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  const includePaths = [
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'vitest.config.ts',
    'README.md',
    'PRIVACY_POLICY.md',
    'CHROME_STORE_PUBLISHING.md',
    'LICENSE',
    'scripts',
    'src',
    'tests',
    'assets',
  ].filter((p) => fs.existsSync(path.join(rootDir, p)));

  execFileSync('zip', ['-rq', zipPath, ...includePaths, '-x', '*.DS_Store*'], {
    cwd: rootDir,
  });
}

async function main() {
  for (const target of targets) {
    if (target !== 'chrome' && target !== 'firefox') {
      throw new Error(`Unsupported target: ${target}`);
    }
    const outDir = path.join(rootDir, 'dist', target);
    console.log(`[build] Building ${target} v${version} -> dist/${target}`);

    await buildPages(outDir);
    await buildSingleScript(
      path.join(rootDir, 'src/background/index.ts'),
      'background.js',
      outDir
    );
    await buildSingleScript(
      path.join(rootDir, 'src/content/index.tsx'),
      'content_script.js',
      outDir
    );

    copyExtensionAssets(outDir);

    const manifest = createManifest(target, version);
    fs.writeFileSync(
      path.join(outDir, 'manifest.json'),
      JSON.stringify(manifest, null, 2) + '\n',
      'utf8'
    );

    if (shouldZip) {
      const zipPath = path.join(
        rootDir,
        'releases',
        `meroshare-analytics-${target}-v${version}.zip`
      );
      zipDir(outDir, zipPath);
      console.log(`[package] Created ${path.relative(rootDir, zipPath)}`);
    }
  }

  if (shouldZip) {
    const sourceZip = path.join(
      rootDir,
      'releases',
      `meroshare-analytics-source-v${version}.zip`
    );
    createSourceZip(sourceZip);
    console.log(`[package] Created ${path.relative(rootDir, sourceZip)}`);
  }
}

main().catch((err) => {
  console.error('[build] Failed:', err);
  process.exit(1);
});
