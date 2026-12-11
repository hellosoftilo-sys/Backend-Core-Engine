# Production Deployment Guide (Ubuntu VPS)

This guide covers deploying `fde-core-api` to an Ubuntu VPS (AWS EC2, Lightsail, DigitalOcean, etc.) using **PM2** for zero-downtime process management and **Nginx + Certbot** for HTTPS reverse proxying.

---

## 1. Server Prerequisites

Install the required system packages on Ubuntu 22.04 / 24.04 LTS:

- **Node.js (22 LTS or 24 LTS)**
- **pnpm** (`corepack enable && corepack prepare pnpm@latest --activate` or `npm i -g pnpm`)
- **PM2** (`npm i -g pm2`)
- **PostgreSQL 16** (`sudo apt install postgresql postgresql-contrib`)
- **Nginx & Certbot** (`sudo apt install nginx certbot python3-certbot-nginx`)

---

## 2. Clone & Environment Setup

Clone the repository into `/var/www/fde-core-api` (or your preferred directory) and create your production `.env` from `.env.example`:

```bash
cd /var/www/fde-core-api
cp .env.example .env
```

### Production `.env` Checklist

Verify these critical variables before starting the app:

| Variable | Recommended Production Value | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Enables production cookie security and optimizations |
| `PORT` | `4000` | Matches `proxy_pass http://127.0.0.1:4000` in Nginx |
| `DATABASE_URL` | `postgresql://user:pass@localhost:5432/fde_core?schema=public` | Production PostgreSQL 16 connection string |
| `JWT_ACCESS_SECRET` | 32+ char random string | Generate with `openssl rand -base64 48` |
| `JWT_REFRESH_SECRET` | 32+ char random string | Generate a distinct secret with `openssl rand -base64 48` |
| `FRONTEND_URL` | `https://app.yourdomain.com` | Comma-separated allowed CORS origins |
| `APP_URL` | `https://api.yourdomain.com` | Public base URL used for local upload links |
| `LOCAL_UPLOAD_DIR` | `uploads` | Served directly by Nginx `/uploads/` |
| `BACKUP_DIR` | `backups` | Protected from HTTP access by Nginx `deny all` |
| `COOKIE_SECURE` | `true` | Required for HTTPS cookie delivery |
| `COOKIE_DOMAIN` | `.yourdomain.com` | Set if frontend and API share a root domain |

---

## 3. Install, Migrate & Seed

```bash
pnpm install --frozen-lockfile
pnpm exec prisma migrate deploy
pnpm exec prisma generate
pnpm exec prisma db seed
pnpm run build
```

> **Note:** `prisma db seed` creates the initial `SUPER_ADMIN` account using `SEED_SUPER_ADMIN_*` values from `.env`. Change the default password immediately after first login.

---

## 4. Start PM2 Process

Ensure the `logs/` directory exists, then start and register PM2 on boot:

```bash
mkdir -p logs
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

> **Why `instances: 1`?**
> `BackupService` runs a scheduled `@Cron(CronExpression.EVERY_DAY_AT_3AM)` database snapshot job. Running a single PM2 instance prevents duplicate concurrent backups across cluster workers.

---

## 5. Configure Nginx & Enable HTTPS

1. Copy and customize the Nginx template:

   ```bash
   sudo cp deploy/nginx.api.conf.example /etc/nginx/sites-available/api.yourdomain.com
   sudo nano /etc/nginx/sites-available/api.yourdomain.com
   ```

   Update `server_name` and verify the `alias` path in `location /uploads/` matches your deployment directory (e.g., `/var/www/fde-core-api/uploads/`).

2. Enable the site and reload Nginx:

   ```bash
   sudo ln -s /etc/nginx/sites-available/api.yourdomain.com /etc/nginx/sites-enabled/
   sudo nginx -t
   sudo systemctl reload nginx
   ```

3. Issue an SSL certificate with Certbot (auto-configures HTTPS & redirects):

   ```bash
   sudo certbot --nginx -d api.yourdomain.com
   ```

---

## 6. Zero-Downtime Updates

Make the deploy script executable once:

```bash
chmod +x deploy/deploy.sh
```

For every subsequent release, run:

```bash
./deploy/deploy.sh
```

This pulls `main`, installs frozen dependencies, runs Prisma migrations, regenerates the client, rebuilds `dist/`, and executes `pm2 reload ecosystem.config.cjs --update-env`.

---

## 7. Hybrid Architecture Notes (Vercel Frontend + VPS Backend)

- **Frontend (Vercel):** Point `NEXT_PUBLIC_API_URL` (or equivalent) to `https://api.yourdomain.com/api/v1`. Vercel builds remain completely unaffected by `deploy/` and `ecosystem.config.cjs`.
- **CORS:** Set `FRONTEND_URL` in `.env` to your Vercel production domain (and preview/custom domains, comma-separated) so NestJS allows credentialed requests.
- **Auth Cookies:** If the frontend and API share a root domain (e.g. `app.yourdomain.com` and `api.yourdomain.com`), set `COOKIE_DOMAIN=.yourdomain.com` and `COOKIE_SECURE=true`.
- **Static Uploads & Backups:** Nginx serves `/uploads/` directly with 30-day caching and blocks `/backups/` with `403 Forbidden`.

---

## 8. GitHub Actions CI/CD Setup

The workflow at `.github/workflows/ci-cd.yml` runs `verify` (install, Prisma generate, lint, build, and Vitest) on every `push` and `pull_request` to `main`.

On `push` to `main`, the `deploy` job runs automatically **only when** `VPS_HOST` is configured in **Settings → Secrets and variables → Actions**; otherwise, it logs a skip message and exits cleanly. Add these 4 repository secrets to enable one-push production deployment:

| Secret | Description | Example |
| --- | --- | --- |
| `VPS_HOST` | Public IP or hostname of the Ubuntu VPS | `203.0.113.10` |
| `VPS_USER` | SSH user with access to the app directory and PM2 | `ubuntu` |
| `VPS_SSH_KEY` | Private SSH key (PEM/OpenSSH) matching `~/.ssh/authorized_keys` on the VPS | `-----BEGIN OPENSSH PRIVATE KEY-----...` |
| `VPS_APP_DIR` | Absolute path to the cloned backend repository on the VPS | `/var/www/fde-core-api` |
