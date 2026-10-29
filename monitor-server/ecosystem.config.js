// PM2 ecosystem config for running on a VM without Docker
module.exports = {
  apps: [
    {
      name: "cdc-monitor",
      script: "server.js",
      cwd: __dirname,
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "200M",
      env: {
        NODE_ENV: "production",
        HEADLESS: "true",
      },
      log_date_format: "YYYY-MM-DD HH:mm:ss",
      error_file: "./data/pm2-error.log",
      out_file: "./data/pm2-out.log",
      merge_logs: true,
    },
  ],
};
