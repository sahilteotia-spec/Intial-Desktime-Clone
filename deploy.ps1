# SR TRACK - 1-Click Zero-Password Automated Deploy
# Automatically builds, uploads, and redeploys to cloud VPS in 15 seconds

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "=======================================================" -ForegroundColor Cyan
Write-Host "  SR TRACK - 1-Click Cloud VPS Automated Deploy" -ForegroundColor Cyan
Write-Host "=======================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Package codebase
Write-Host "[1/3] Packaging latest build into deploy.tar.gz..." -ForegroundColor Yellow
tar -czf deploy.tar.gz --exclude="node_modules" --exclude=".git" --exclude="desktop" --exclude="*.log" --exclude="server/public/uploads/*" --exclude="*.exe" client server docker-compose.prod.yml

# 2. Upload via SCP
Write-Host "[2/3] Uploading deploy.tar.gz to VPS (139.99.122.52)..." -ForegroundColor Yellow
scp -P 20061 deploy.tar.gz root@139.99.122.52:/root/

# 3. Remote extraction & container restart
Write-Host "[3/3] Extracting and restarting Docker containers on cloud VPS..." -ForegroundColor Yellow
$remoteCommand = "tar -xzf /root/deploy.tar.gz -C /root/app && cd /root/app && docker compose -f docker-compose.prod.yml up -d --build"
ssh -p 20061 root@139.99.122.52 "bash -c '$remoteCommand'"

Write-Host ""
Write-Host "=======================================================" -ForegroundColor Green
Write-Host "  DEPLOYMENT SUCCESSFUL!" -ForegroundColor Green
Write-Host "  Live URL: https://steadyrabbit.duckdns.org" -ForegroundColor Green
Write-Host "=======================================================" -ForegroundColor Green
Write-Host ""
