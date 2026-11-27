Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " 🌐 Steady Rabbit / DeskTime Cloudflare Public Tunnel" -ForegroundColor Yellow
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "Your local PC is acting as the secure server." -ForegroundColor Green
Write-Host "Ensure your backend server is running on port 5000." -ForegroundColor White
Write-Host "Press Ctrl + C anytime to stop sharing." -ForegroundColor Gray
Write-Host ""

& "$PSScriptRoot\cloudflared.exe" tunnel --url http://localhost:5000
