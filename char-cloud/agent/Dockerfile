FROM mcr.microsoft.com/playwright:v1.57.0-noble

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends xvfb fluxbox x11vnc novnc websockify nginx apache2-utils && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY . .

RUN mkdir -p /data /run/nginx
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
RUN chmod +x /app/start.sh

ENV DISPLAY=:99
ENV BROWSER_PROFILE=/data/browser-profile
ENV HEADLESS=false
EXPOSE 8080
CMD ["/app/start.sh"]
