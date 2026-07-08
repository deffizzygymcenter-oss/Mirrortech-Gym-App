---
name: Hikvision ngrok tunnel configuration
description: How the Hikvision access control device is reached from the iSHIELD API, including the pm2 tunnel config on the gym PC.
---

## Working configuration (as of 2026-07-08)

### Device record in Neon DB (`devices` table)
- **host:** `croak-uselessly-habitat.ngrok-free.dev`
- **port:** `443`
- **protocol:** `https`
- **username:** `admin`
- **location:** `Main Entrance`
- **name:** `front door`

### Why this works
The Render cloud API (and the local gym PC API) cannot reach `192.168.0.122` directly via raw HTTP — the connection times out even though TCP is open. The solution is to route all Hikvision ISAPI calls through the ngrok public tunnel, which the gym PC's `ishield-tunnel` pm2 process forwards to the device's LAN IP.

### Gym PC ngrok tunnel (`C:\ishield\tunnel-config.json`)
```json
{
  "apps": [{
    "name": "ishield-tunnel",
    "script": "C:\\Users\\iSHIELD\\AppData\\Local\\Microsoft\\WinGet\\Links\\ngrok.exe",
    "args": "http 192.168.0.122:80 --domain=croak-uselessly-habitat.ngrok-free.dev --authtoken 3FzhE8GDWZd8FJahLE3px1GDlTi_7PF4ws9W71PPw5phwDDDk",
    "exec_mode": "fork",
    "watch": false
  }]
}
```

Started with: `pm2 start C:\ishield\tunnel-config.json` then `pm2 save`

**Why:** The ngrok tunnel was previously misconfigured to forward to `port 3000` (the gym web app). Changing the args to `http 192.168.0.122:80` makes the tunnel forward all public HTTPS requests to the Hikvision device on the local LAN.

**How to apply:** 
- Never change the `devices` table host away from `croak-uselessly-habitat.ngrok-free.dev`.
- No DB seed scripts touch the `devices` table — safe.
- If the tunnel breaks, re-check that `ishield-tunnel` is running via `pm2 describe ishield-tunnel` and that `args` still includes `192.168.0.122:80`, not `3000`.
- If `pm2 start tunnel-config.json` is needed again: stop old process first with `pm2 delete ishield-tunnel`, then `pm2 start C:\ishield\tunnel-config.json`, then `pm2 save`.
