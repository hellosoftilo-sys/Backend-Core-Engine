#!/usr/bin/env bash
set -euo pipefail

# Resolve backend root directory regardless of where the script is invoked from
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

cd "${APP_DIR}"

echo "==> Ensuring logs directory exists..."
mkdir -p logs

echo "==> Pulling latest changes from origin/main..."
git pull origin main

echo "==> Installing dependencies..."
pnpm install --frozen-lockfile

echo "==> Applying database migrations..."
pnpm exec prisma migrate deploy

echo "==> Generating Prisma client..."
pnpm exec prisma generate

echo "==> Building NestJS production bundle..."
pnpm run build

echo "==> Reloading PM2 process with zero downtime..."
pm2 reload ecosystem.config.cjs --update-env

echo "==> Deployment complete!"
