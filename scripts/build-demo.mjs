/**
 * Builds the browser demo of "Summarise with LinkPeek" into dist-demo/ (index.html and app.js): LinkPeek's
 * real code, with the four made-up test pages and the popup's styles put in. See e2e/demo/app.ts.
 *
 *   node scripts/build-demo.mjs
 */
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const out = at('dist-demo');
await mkdir(out, { recursive: true });

const page = (name) => readFile(at(`test-pages/journey/${name}.html`), 'utf8');
const pages = { front: await page('index'), article: await page('seven-injured'), post: await page('post'), paywalled: await page('paywalled') };

await build({
  entryPoints: [at('e2e/demo/app.ts')],
  outfile: `${out}/app.js`,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
  define: {
    __DEMO_CSS__: JSON.stringify(await readFile(at('src/content/styles.css'), 'utf8')),
    __DEMO_PAGES__: JSON.stringify(pages),
    // A test build's settings: the made-up social site counts as social media, and nothing is sent anywhere.
    __E2E__: 'true',
    __LIVE__: 'false',
    __API_URL__: '""',
    __STORY_API_URL__: '""',
    'process.env': '{}',
  },
  plugins: [
    {
      // The AI is scripted here: Anthropic's SDK is never called, so a stand-in keeps it out of the page.
      name: 'no-anthropic-sdk',
      setup(b) {
        b.onResolve({ filter: /^@anthropic-ai\/sdk/ }, () => ({ path: 'anthropic-sdk-stand-in', namespace: 'stand-in' }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, () => ({
          contents: 'class E extends Error {} export default class Anthropic { static APIConnectionTimeoutError = E; static AuthenticationError = E; static PermissionDeniedError = E; static NotFoundError = E; static RateLimitError = E; static APIError = E; static AnthropicError = E; }',
          loader: 'js',
        }));
      },
    },
  ],
});
await copyFile(at('e2e/demo/index.html'), `${out}/index.html`);
console.log(`Built the browser demo into ${out}`);
