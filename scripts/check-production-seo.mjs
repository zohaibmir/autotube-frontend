import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'

const read = file => readFileSync('dist/' + file, 'utf8')
const origin = 'https://plotfinch.com'
const urls = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1])
assert.ok(read('robots.txt').includes('Sitemap: ' + origin + '/sitemap.xml'))
assert.ok(urls.includes(origin + '/') && urls.includes(origin + '/pricing'))
assert.equal(new Set(urls).size, urls.length)
for (const url of urls) {
  const { pathname } = new URL(url)
  assert.equal(url, origin + pathname)
  assert.doesNotMatch(pathname, /^\/(app|login|signup|reset-password|forgot-password)(\/|$)/)
  const html = read(pathname === '/' ? 'index.html' : pathname.slice(1) + '.html')
  assert.ok(html.includes('name="robots" content="index, follow"'), url)
  assert.ok(html.includes('rel="canonical" href="' + url + '"'), url)
  const image = html.match(/property="og:image" content="([^"]+)"/)?.[1]
  assert.ok(image?.startsWith(origin + '/'), url)
  assert.ok(statSync('dist' + new URL(image).pathname).size > 0, url)
}
assert.match(read('app-shell.html'), /name="robots" content="noindex, nofollow"/)
console.log('Verified production indexing and share images for', urls.length, 'pages')
