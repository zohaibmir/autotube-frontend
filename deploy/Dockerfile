FROM nginxinc/nginx-unprivileged:1.28-alpine
LABEL com.azure.containerizationassist.createdby="containerization-assist"
WORKDIR /usr/share/nginx/html
COPY site.conf /etc/nginx/conf.d/default.conf
COPY dist/ /usr/share/nginx/html/
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
USER 101
