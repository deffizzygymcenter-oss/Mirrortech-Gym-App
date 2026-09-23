# iSHIELD USB fingerprint bridge

This bridge lets the gym web app enroll a Hikvision **DS-K1F820-F** directly
from the USB reader. It uses the vendor `FPModule_FpEnroll` SDK call to create
the 512-byte Hikvision fingerprint template in memory, then returns it to the
browser over loopback. No template file is created.

## Gym PC setup

1. Copy the licensed `FPModule_SDK.dll` supplied with the Hikvision SDK/iVMS
   installation to this directory.
2. From `C:\ishield`, start the bridge:

   ```powershell
   python scripts\fingerprint-bridge.py
   ```

   The PM2 ecosystem file starts it automatically for the normal gym-PC setup.
3. Open `http://127.0.0.1:18082/healthz`. It should return `scanner: ready`.
4. Keep iVMS-4200 closed while enrolling. The SDK cannot open the reader while
   another program owns it.

The bridge binds only to `127.0.0.1`, allows only the gym app origins, uses no
external network calls, and never logs or persists fingerprint templates.