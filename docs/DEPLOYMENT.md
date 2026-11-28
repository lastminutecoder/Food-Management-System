# Ubuntu Server Deployment Guide — BAUST National CSE Fest 2027

1. **Provision Ubuntu 24.04 LTS Server**:
   - Install Docker Engine & Docker Compose plugin (`apt install docker.io docker-compose-v2 ufw`).
   - Enable firewall: `ufw allow 22,80,443/tcp && ufw enable`.
2. **Initialize PostgreSQL & Application Stack**:
   - Configure `.env` with strong `POSTGRES_PASSWORD` and JWT secrets.
   - Launch stack: `docker compose -f docker/docker-compose.yml up -d --build`.
3. **TLS Termination**:
   - Install Certbot (`certbot --nginx -d festfood.baust.edu.bd`) for automatic Let's Encrypt HTTPS certificates (required for HTML5 Camera API `getUserMedia` on mobile counter devices).
4. **Automated Hourly Backup Cron**:
   - `0 * * * * docker exec baust-postgres pg_dump -U fest_admin baust_cse_fest_2027 | gzip > /backups/fest_$(date +\%F_\%H).sql.gz`
