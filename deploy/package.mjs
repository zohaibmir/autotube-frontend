import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs'
import { resolve } from 'node:path'

const output = resolve(process.argv[2])
const { routes, globalHeaders } = JSON.parse(readFileSync('public/staticwebapp.config.json'))
const headers = (obj, always = true) => Object.entries(obj).map(([k,v]) => `add_header ${k} "${v}"${always ? ' always' : ''};`).join('\n')
const publicHtmlCache = { 'Cache-Control': 'public, max-age=0, s-maxage=300, must-revalidate' }
const privateHtmlCache = { 'Cache-Control': 'private, no-store' }
const locations = routes.map(({route, redirect, statusCode, rewrite, headers: extra}) => {
  const match = route.endsWith('*') ? '^~ ' + route.slice(0,-1) : '= ' + route
  const cache = rewrite ? privateHtmlCache : publicHtmlCache
  return redirect ? `location ${match} { return ${statusCode} ${redirect}; }`
    : `location ${match} { ${headers({...globalHeaders,...cache,...extra})} try_files ${rewrite} =404; }`
})
mkdirSync(output, {recursive:true})
cpSync('dist', output + '/dist', {recursive:true})
cpSync('deploy/Dockerfile', output + '/Dockerfile')
writeFileSync(output + '/site.conf', `server {
  listen 8080;
  server_name _;
  if ($host = www.plotfinch.com) { return 308 https://plotfinch.com$request_uri; }
  root /usr/share/nginx/html;
  absolute_redirect off;
  gzip on;
  gzip_vary on;
  gzip_min_length 1024;
  gzip_comp_level 5;
  gzip_types text/css application/javascript application/json image/svg+xml;
  ${headers(globalHeaders)}
  ${locations.join('\n')}
  location = /healthz { return 200 'ok'; }
  location ^~ /assets/ {
    ${headers(globalHeaders)}
    ${headers({ 'Cache-Control': 'public, max-age=31536000, immutable' }, false)}
    try_files $uri =404;
  }
  location ^~ /videos/ {
    ${headers(globalHeaders)}
    ${headers({ 'Cache-Control': 'public, max-age=604800, stale-while-revalidate=86400' }, false)}
    try_files $uri =404;
  }
  location ^~ /icons/ {
    ${headers(globalHeaders)}
    ${headers({ 'Cache-Control': 'public, max-age=604800, stale-while-revalidate=86400' }, false)}
    try_files $uri =404;
  }
  location ~* \\.(woff2|png|jpg|webp|svg)$ {
    ${headers(globalHeaders)}
    ${headers({ 'Cache-Control': 'public, max-age=604800, stale-while-revalidate=86400' }, false)}
    try_files $uri =404;
  }
  location / {
    ${headers(globalHeaders)}
    ${headers(publicHtmlCache, false)}
    try_files $uri $uri.html $uri/index.html /app-shell.html;
  }
}`)
