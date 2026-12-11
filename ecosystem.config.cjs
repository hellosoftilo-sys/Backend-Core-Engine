/**
 * PM2 Production Process Configuration for fde-core-api
 *
 * Start:  pm2 start ecosystem.config.cjs
 * Reload: pm2 reload ecosystem.config.cjs --update-env
 */
module.exports = {
  apps: [
    {
      name: 'fde-core-api',
      script: 'dist/main.js',
      cwd: __dirname,

      // Single instance is recommended so the 3:00 AM @Cron daily backup job
      // executes once instead of duplicating across cluster workers.
      instances: 1,
      exec_mode: 'fork',

      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      kill_timeout: 5000,

      env: {
        NODE_ENV: 'production',
      },
      env_production: {
        NODE_ENV: 'production',
      },

      out_file: './logs/pm2-out.log',
      error_file: './logs/pm2-error.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
    },
  ],
};
