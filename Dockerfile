# Multi-language image: the Node.js server and the Python scanner scripts it starts.

FROM node:20-slim

# Install Python
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 \
      python3-pip \
      python3-venv \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Python deps (into a venv to avoid system-Python conflicts on Debian)
COPY requirements.txt ./
RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt

# Put venv on PATH so `python3` in server.js resolves to the venv Python
ENV PATH="/opt/venv/bin:${PATH}"

# Node deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# App source
COPY . .

EXPOSE 3000
CMD ["node", "server.js"]
