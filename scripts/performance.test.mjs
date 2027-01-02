import assert from 'node:assert/strict'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'vite'
import { assertPerformanceBudgets, measureInitialJs, PERFORMANCE_BUDGETS } from './performance-budget.mjs'

test('container cache directives retain global headers and do not cache missing assets', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'plotfinch-package-test-'))
  try {
    await mkdir(path.join(root, 'public'))
    await mkdir(path.join(root, 'deploy'))
    await mkdir(path.join(root, 'dist'))
    await writeFile(path.join(root, 'public/staticwebapp.config.json'), JSON.stringify({
      globalHeaders: { 'X-Frame-Options': 'SAMEORIGIN' },
      routes: [{ route: '/app', rewrite: '/app-shell.html' }],
    }))
    await writeFile(path.join(root, 'deploy/Dockerfile'), 'FROM nginx\n')
    execFileSync(process.execPath, [path.resolve('deploy/package.mjs'), path.join(root, 'output')], { cwd: root })
    const config = await readFile(path.join(root, 'output/site.conf'), 'utf8')
    for (const location of ['location ^~ /assets/', 'location ^~ /videos/', 'location ^~ /icons/', 'location ~*', 'location / {']) {
      const block = config.slice(config.indexOf(location), config.indexOf('}', config.indexOf(location)))
      assert.match(block, /add_header X-Frame-Options "SAMEORIGIN" always;/)
      assert.match(block, /add_header Cache-Control "[^"]+";/)
    }
    assert.match(config, /location = \/app \{[^}]*Cache-Control "private, no-store" always;/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

function chunk(fileName, code, imports = [], isEntry = false) {
  return { type: 'chunk', fileName, code, imports, isEntry, modules: {} }
}

test('initial JS includes shared static imports once, but not lazy routes', () => {
  const bundle = {
    'entry.js': chunk('entry.js', 'entry', ['shared.js', 'shared.js'], true),
    'shared.js': chunk('shared.js', 'shared', ['entry.js']),
    'private.js': chunk('private.js', 'private dashboard code'),
  }
  const report = measureInitialJs(bundle)
  assert.deepEqual(report.chunks.map(({ file }) => file), ['entry.js', 'shared.js'])
  assert.equal(report.initialBytes, Buffer.byteLength('entryshared'))
  assert.equal(report.initialGzipBytes, gzipSync('entry').length + gzipSync('shared').length)
  const withPage = measureInitialJs(bundle, ['private.js'])
  assert.equal(withPage.initialBytes, report.initialBytes + Buffer.byteLength('private dashboard code'))
  const withBootstrap = measureInitialJs(bundle, [], 'consent bootstrap')
  assert.equal(withBootstrap.initialBytes, report.initialBytes + Buffer.byteLength('consent bootstrap'))
  assert.equal(withBootstrap.initialGzipBytes, report.initialGzipBytes + gzipSync('consent bootstrap').length)
  assert.throws(() => measureInitialJs({ 'entry.js': chunk('entry.js', '', ['missing.js'], true) }), /Missing JavaScript chunk/)
})

test('bundle and lab metrics fail budgets above their thresholds, not at them', () => {
  const bundle = { initialBytes: PERFORMANCE_BUDGETS.initialBytes, initialGzipBytes: PERFORMANCE_BUDGETS.initialGzipBytes }
  const page = { route: '/', lcpMs: PERFORMANCE_BUDGETS.lcpMs, cls: PERFORMANCE_BUDGETS.cls }
  assert.doesNotThrow(() => assertPerformanceBudgets(bundle, [page]))
  for (const key of ['initialBytes', 'initialGzipBytes']) {
    assert.throws(() => assertPerformanceBudgets({ ...bundle, [key]: bundle[key] + 1 }, [page]), /Performance budgets failed/)
  }
  assert.throws(() => assertPerformanceBudgets(bundle, [{ ...page, lcpMs: page.lcpMs + 1 }]), /lab LCP/)
  assert.throws(() => assertPerformanceBudgets(bundle, [{ ...page, cls: page.cls + 0.001 }]), /lab CLS/)
})

test('missing or invalid measurements cannot produce a passing audit', () => {
  const bundle = { initialBytes: 100, initialGzipBytes: 50 }
  assert.throws(() => assertPerformanceBudgets(bundle, []), /No Lighthouse pages/)
  for (const value of [undefined, NaN, Infinity, -1]) {
    assert.throws(() => assertPerformanceBudgets(bundle, [{ route: '/', lcpMs: value, cls: 0 }]), /lab LCP/)
    assert.throws(() => assertPerformanceBudgets({ ...bundle, initialGzipBytes: value }, [{ route: '/', lcpMs: 100, cls: 0 }]), /gzip bytes/)
  }
})

test('development watcher ignores generated reports but watches source changes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vidora-vite-watch-'))
  const directories = ['src', '.vercel', '.vercel/output', 'performance-results', 'playwright-report']
  const files = ['src/watch-probe.js', '.vercel/output/watch-probe.html', 'performance-results/watch-probe.json', 'playwright-report/watch-probe.html']
  let server
  try {
    for (const dir of directories) await mkdir(path.join(root, dir))
    for (const file of files) await writeFile(path.join(root, file), 'initial')
    server = await createServer({
      configFile: path.resolve('vite.config.js'),
      root,
      appType: 'custom',
      logLevel: 'silent',
      server: { middlewareMode: true, open: false },
    })
    await new Promise((resolve) => server.watcher.once('ready', resolve))
    const changed = []
    server.watcher.on('change', (file) => changed.push(path.relative(root, file)))
    for (const file of files) await writeFile(path.join(root, file), 'changed')
    const deadline = Date.now() + 5000
    while (!changed.includes(files[0]) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.deepEqual(changed, [files[0]])
  } finally {
    await server?.close()
    for (const file of files) await unlink(path.join(root, file))
    for (const dir of directories.reverse()) await rmdir(path.join(root, dir))
    for (const file of ['_metadata.json', 'package.json']) {
      await rm(path.join(root, '.vite/deps', file), { force: true })
    }
    for (const dir of ['.vite/deps', '.vite']) {
      await rmdir(path.join(root, dir)).catch((error) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
    await rmdir(root)
  }
})
