import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
const apiOrigin = (process.env.PUBLIC_API_ORIGIN || '').replace(/\/$/, '');
if (apiOrigin && (new URL(apiOrigin).origin !== apiOrigin || !apiOrigin.startsWith('https://')))
  throw Error('PUBLIC_API_ORIGIN must be an HTTPS origin.');
mkdirSync('dist', { recursive: true });
for (const name of ['inter', 'manrope']) {
  const folder = 'node_modules/@fontsource-variable/' + name;
  copyFileSync(folder + '/files/' + name + '-latin-wght-normal.woff2', 'dist/' + name + '.woff2');
  copyFileSync(folder + '/LICENSE', 'dist/' + name + '-license.txt');
}
for (const file of ['index.html', 'mark.svg', 'style.css']) copyFileSync('web/' + file, 'dist/' + file);
await build({
  entryPoints: ['web/app.jsx'],
  outfile: 'dist/app.js',
  jsx: 'automatic',
  bundle: true,
  minify: true,
  legalComments: 'external',
  define: {
    'process.env.NODE_ENV': '"production"',
    'process.env.PUBLIC_API_ORIGIN': JSON.stringify(apiOrigin),
  },
});
await build({
  entryPoints: ['tools/demo.js'],
  outfile: 'dist-demo.cjs',
  platform: 'node',
  format: 'cjs',
  bundle: true,
  external: ['mongoose'],
  target: 'node22',
  minify: true,
  legalComments: 'external',
});
