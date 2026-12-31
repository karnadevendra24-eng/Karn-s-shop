# Deploying KARN BROTHERS to Hostinger

Because this website includes a **Node.js + Express backend** (authentication, manual UPI verification, private PDF streaming, and Admin file uploads), **basic PHP shared hosting cannot run it directly**.

Choose one of these two Hostinger options:
- **Option A (Easiest):** **Hostinger Node.js Web App Hosting** (available on Hostinger Business/Cloud Web Hosting plans with Node.js app support).
- **Option B (Full Control):** **Hostinger KVM VPS** (Ubuntu + Node.js 22 + PM2 + Nginx + free Let's Encrypt SSL).

---

## 1. Required Environment Variables

Set these in Hostinger's Environment Variables panel (or `.env` on VPS — never commit `.env` with real secrets to GitHub):

```env
NODE_ENV=production
PORT=3000
APP_URL=https://yourdomain.com
COOKIE_SAMESITE=lax
SESSION_SECRET=<generate-a-long-random-64-char-hex-string>

# Optional: persist data & uploads OUTSIDE your deploy folder so redeploys never wipe them
KB_DATA_DIR=/absolute/persistent/path/data
KB_STORAGE_DIR=/absolute/persistent/path/storage

# Optional SMTP email settings (for password reset & email verification)
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
MAIL_FROM="KARN BROTHERS <noreply@yourdomain.com>"
```

Generate a secure `SESSION_SECRET` with:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 2. Option A: Hostinger Node.js Web App Hosting

1. Push this project to a private GitHub repository (or upload a ZIP **excluding `node_modules/` and `dist/`**).
2. In **hPanel → Websites → Add Website → Node.js Web App** (or connect GitHub repo):
   - **Node.js version:** `22.x`
   - **Install command:** `npm install`
   - **Build command:** `npm run build`
   - **Start command:** `npm run start:prod`
     *(This runs `node dist/server.mjs` cleanly without needing `tsx` in production.)*
3. Add the environment variables from Section 1 in hPanel.
4. Make sure SSL (HTTPS) is enabled on your domain so secure login cookies work on all mobile and desktop browsers.
5. **Copy your existing data & uploads** (if migrating live data):
   - `server/data/store.json` → `<KB_DATA_DIR>/store.json` (or `server/data/store.json` if `KB_DATA_DIR` is unset)
   - `server/storage/public_media/` (includes your `upi-qr-phonepe.jpg` QR and book covers) → `<KB_STORAGE_DIR>/public_media/`
   - `server/storage/private_pdfs/` → `<KB_STORAGE_DIR>/private_pdfs/`
   - `server/storage/payment_proofs/` → `<KB_STORAGE_DIR>/payment_proofs/`

---

## 3. Option B: Hostinger KVM VPS (Recommended for Growth)

```bash
# 1. Install Node.js 22, Nginx, PM2, Certbot (Ubuntu)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx certbot python3-certbot-nginx
sudo npm install -g pm2

# 2. Upload or clone the project to /var/www/karnbrothers
cd /var/www/karnbrothers
npm install
npm run build

# 3. Create .env using .env.example (set NODE_ENV=production, APP_URL, SESSION_SECRET, KB_DATA_DIR, KB_STORAGE_DIR)
cp .env.example .env
nano .env

# 4. Start with PM2 and enable auto-start on reboot
pm2 start dist/server.mjs --name karnbrothers
pm2 save
pm2 startup
```

Configure Nginx as a reverse proxy to `http://127.0.0.1:3000`:

```nginx
server {
    server_name yourdomain.com www.yourdomain.com;
    client_max_body_size 60M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Then enable HTTPS SSL:
```bash
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
```

> **Important:** `client_max_body_size 60M;` ensures up to 50 MB PDF book uploads and 10 MB cover/QR image uploads never fail with a `413` error.

---

## 4. Post-Deploy Checklist

- Visit `https://yourdomain.com` → Sign in and verify the **Choose Your Class** cards and book covers load crisply.
- Visit `https://yourdomain.com/admin/login` (or `https://yourdomain.com/#/admin/login`) → Sign in with your Master Admin email.
- Open **Admin → UPI Settings** → Confirm your PhonePe QR code, Payee Name (`Mina Devi`), and UPI ID (`9934228465-2@ybl`) show **LIVE**.
- Open **Admin → eBooks** → Click **Clean Unused Files** if any old unreferenced files appear, and verify your published eBook PDF & cover load cleanly.
- Back up `KB_DATA_DIR` and `KB_STORAGE_DIR` regularly.
