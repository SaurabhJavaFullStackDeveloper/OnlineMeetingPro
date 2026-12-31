import { build, context } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';
export async function buildApp(watch = false) {
  await mkdir('dist/assets', { recursive: true });
  const html = (await readFile('index.html', 'utf8'))
    .replace('<script type="module" src="/src/main.jsx"></script>', '<script type="module" src="/assets/app.js"></script>')
    .replace('</head>', '<link rel="stylesheet" href="/assets/app.css" /></head>');
  await writeFile('dist/index.html', html);
  // Resolve files through Node so builds also work in restricted workspace environments.
  const files = { name: 'workspace-files', setup(b) {
    b.onResolve({ filter: /.*/ }, args => {
      if (args.kind === 'entry-point') return { path: path.resolve('src/main.jsx'), namespace: 'workspace' };
      const base = args.importer || path.resolve('src/main.jsx');
      const require = createRequire(base);
      let resolved;
      try { resolved = require.resolve(args.path); }
      catch {
        const candidate = path.resolve(path.dirname(base), args.path);
        for (const ext of ['', '.js', '.jsx', '.css']) {
          try { resolved = require.resolve(candidate + ext); break; } catch {}
        }
      }
      if (!resolved) return { errors: [{ text: 'Cannot resolve ' + args.path }] };
      return { path: resolved, namespace: 'workspace' };
    });
    b.onLoad({ filter: /.*/, namespace: 'workspace' }, async args => ({
      contents: await readFile(args.path, 'utf8'),
      loader: ({ '.jsx': 'jsx', '.css': 'css', '.json': 'json' })[path.extname(args.path)] || 'js',
      watchFiles: [args.path]
    }));
  }};
  const signalUrl = process.env.MEETING_SIGNAL_URL || '';
  const iceServers = process.env.MEETING_ICE_SERVERS
    ? JSON.parse(process.env.MEETING_ICE_SERVERS)
    : [{ urls: 'stun:stun.l.google.com:19302' }];
  if (!Array.isArray(iceServers) || !iceServers.length || iceServers.some(server => !server?.urls)) {
    throw new Error('MEETING_ICE_SERVERS must be a JSON array of ICE servers with urls.');
  }
  if (signalUrl && !/^wss?:\/\//i.test(signalUrl)) {
    throw new Error('MEETING_SIGNAL_URL must be a ws:// or wss:// URL ending in /signal.');
  }
  const options = { absWorkingDir: process.cwd(), tsconfigRaw: {}, entryPoints: ['vertex-entry'], plugins: [files], bundle: true, outfile: 'dist/assets/app.js', format: 'esm', jsx: 'automatic', minify: !watch, sourcemap: watch, define: {
    'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production'),
    '__SIGNAL_URL__': JSON.stringify(signalUrl),
    '__ICE_SERVERS__': JSON.stringify(iceServers),
    '__VERCEL_HOSTED__': JSON.stringify(process.env.VERCEL === '1')
  }, logLevel: 'info' };
  if (watch) { const ctx = await context(options); await ctx.rebuild(); await ctx.watch(); return ctx; }
  await build(options);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await buildApp();
