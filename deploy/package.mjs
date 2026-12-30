import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs'
import { resolve } from 'node:path'

const output = resolve(process.argv[2])
const { routes, globalHeaders } = JSON.parse(readFileSync('public/staticwebapp.config.json'))
const headers = obj => Object.entries(obj).map(([k,v]) => `add_header ${k} "${v}" always;`).join('\n')
const locations = routes.map(({route, redirect, statusCode, rewrite, headers: extra}) => {
  const match = route.endsWith('*') ? '^~ ' + route.slice(0,-1) : '= ' + route
  return redirect ? `location ${match} { return ${statusCode} ${redirect}; }`
    : `location ${match} { ${headers({...globalHeaders,...extra})} try_files ${rewrite} =404; }`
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
  gzip_types text/css application/javascript application/json image/svg+xml;
  ${headers(globalHeaders)}
  ${locations.join('\n')}
  location = /healthz { return 200 'ok'; }
  location ~* \\.(js|css|png|jpg|webp|svg|woff2|mp4)$ { try_files $uri =404; }
  location / { try_files $uri $uri.html $uri/index.html /app-shell.html; }
}`)
