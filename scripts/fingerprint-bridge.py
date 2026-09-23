"""
Local Hikvision DS-K1F820-F fingerprint bridge.

The browser cannot call Hikvision's native USB SDK directly. This small
loopback-only service loads the vendor FPModule_SDK.dll on the gym PC, runs
the SDK's multi-press enrollment flow, and returns the resulting 512-byte
template as base64. It never writes fingerprint data to disk or logs it.

Place the vendor FPModule_SDK.dll beside this file in:
    scripts/fingerprint-bridge/FPModule_SDK.dll

Or set HIKVISION_FINGERPRINT_SDK_DLL to an absolute path in .env.gym.
Run:
    python scripts/fingerprint-bridge.py
"""

from __future__ import annotations

import base64
import ctypes
import json
import os
import sys
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit


HOST = "127.0.0.1"
PORT = int(os.environ.get("FINGERPRINT_BRIDGE_PORT", "18082"))
ROOT = Path(__file__).resolve().parent
DEFAULT_DLL = ROOT / "fingerprint-bridge" / "FPModule_SDK.dll"
TEMPLATE_SIZE = 512
CAPTURE_TIMEOUT_SECONDS = 60
ALLOWED_ORIGINS = {
    origin.strip().rstrip("/")
    for origin in os.environ.get(
        "FINGERPRINT_BRIDGE_ALLOWED_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,"
        "https://deffizzygym.com,https://www.deffizzygym.com,"
        "https://mirrortech-gym-app.vercel.app",
    ).split(",")
    if origin.strip()
}

CAPTURE_LOCK = threading.Lock()
SDK_LOCK = threading.Lock()
SDK: Any | None = None

SDK_ERRORS = {
    1: "The fingerprint reader could not communicate with the SDK.",
    2: "Fingerprint capture timed out. Place the finger on the reader and try again.",
    3: "The fingerprint could not be enrolled. Use a clean, steady finger and follow the prompts.",
    4: "The fingerprint SDK received invalid parameters.",
    5: "The SDK could not extract fingerprint features. Try again with a better finger position.",
}


def json_response(handler: BaseHTTPRequestHandler, status: int, payload: dict[str, Any]) -> None:
    body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    origin = handler.headers.get("Origin", "")
    if origin in ALLOWED_ORIGINS:
        handler.send_header("Access-Control-Allow-Origin", origin)
        handler.send_header("Vary", "Origin")
    handler.end_headers()
    handler.wfile.write(body)


def get_sdk() -> Any:
    global SDK
    with SDK_LOCK:
        if SDK is not None:
            return SDK
        dll_path = Path(
            os.environ.get("HIKVISION_FINGERPRINT_SDK_DLL", str(DEFAULT_DLL)),
        ).expanduser()
        if not dll_path.is_file():
            raise RuntimeError(
                "Hikvision SDK not installed. Copy FPModule_SDK.dll to "
                f"{DEFAULT_DLL} or set HIKVISION_FINGERPRINT_SDK_DLL."
            )
        if sys.platform != "win32":
            raise RuntimeError("The Hikvision USB fingerprint bridge must run on Windows.")
        try:
            library = ctypes.WinDLL(str(dll_path))
        except OSError as error:
            raise RuntimeError(f"Could not load Hikvision fingerprint SDK: {error}") from error

        library.FPModule_OpenDevice.restype = ctypes.c_int
        library.FPModule_CloseDevice.restype = ctypes.c_int
        library.FPModule_SetTimeout.argtypes = [ctypes.c_int]
        library.FPModule_SetTimeout.restype = ctypes.c_int
        library.FPModule_FpEnroll.argtypes = [ctypes.POINTER(ctypes.c_ubyte)]
        library.FPModule_FpEnroll.restype = ctypes.c_int
        library.FPModule_GetQuality.argtypes = [ctypes.POINTER(ctypes.c_ubyte)]
        library.FPModule_GetQuality.restype = ctypes.c_int
        SDK = library
        return library


def capture_template() -> dict[str, Any]:
    with CAPTURE_LOCK:
        sdk = get_sdk()
        opened = sdk.FPModule_OpenDevice()
        if opened != 0:
            raise RuntimeError(
                "The fingerprint reader is not available. Check the USB cable and "
                "close iVMS-4200 if it is using the reader."
            )
        try:
            sdk.FPModule_SetTimeout(CAPTURE_TIMEOUT_SECONDS)
            template = (ctypes.c_ubyte * TEMPLATE_SIZE)()
            result = sdk.FPModule_FpEnroll(template)
            if result != 0:
                raise RuntimeError(SDK_ERRORS.get(result, f"Fingerprint SDK error {result}."))
            raw = bytes(template)
            quality = sdk.FPModule_GetQuality(template)
            return {
                "templateBase64": base64.b64encode(raw).decode("ascii"),
                "bytes": len(raw),
                "quality": max(0, min(100, int(quality))),
            }
        finally:
            sdk.FPModule_CloseDevice()


def scanner_ready() -> None:
    sdk = get_sdk()
    opened = sdk.FPModule_OpenDevice()
    if opened != 0:
        raise RuntimeError(
            "The fingerprint reader is not available. Check the USB cable and "
            "close iVMS-4200 if it is using the reader."
        )
    sdk.FPModule_CloseDevice()


class BridgeHandler(BaseHTTPRequestHandler):
    server_version = "iSHIELD-Fingerprint-Bridge/1.0"

    def log_message(self, _format: str, *_args: Any) -> None:
        # Never log request bodies or biometric data.
        return

    def _origin_allowed(self) -> bool:
        origin = self.headers.get("Origin", "")
        return not origin or origin in ALLOWED_ORIGINS

    def do_OPTIONS(self) -> None:  # noqa: N802
        if not self._origin_allowed():
            json_response(self, HTTPStatus.FORBIDDEN, {"error": "Origin not allowed"})
            return
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin", ""))
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        if not self._origin_allowed():
            json_response(self, HTTPStatus.FORBIDDEN, {"error": "Origin not allowed"})
            return
        route = urlsplit(self.path).path
        if route == "/healthz":
            try:
                scanner_ready()
                json_response(self, HTTPStatus.OK, {"ok": True, "scanner": "ready"})
            except RuntimeError as error:
                json_response(self, HTTPStatus.SERVICE_UNAVAILABLE, {"ok": False, "error": str(error)})
            return
        json_response(self, HTTPStatus.NOT_FOUND, {"error": "Not found"})

    def do_POST(self) -> None:  # noqa: N802
        if not self._origin_allowed():
            json_response(self, HTTPStatus.FORBIDDEN, {"error": "Origin not allowed"})
            return
        route = urlsplit(self.path).path
        if route != "/capture":
            json_response(self, HTTPStatus.NOT_FOUND, {"error": "Not found"})
            return
        try:
            captured = capture_template()
            json_response(self, HTTPStatus.OK, {"ok": True, **captured})
        except RuntimeError as error:
            json_response(self, HTTPStatus.SERVICE_UNAVAILABLE, {"ok": False, "error": str(error)})
        except Exception:
            json_response(self, HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": "Fingerprint bridge failed"})


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), BridgeHandler)
    print(f"iSHIELD fingerprint bridge listening on http://{HOST}:{PORT}")
    print("Biometric templates stay in memory and are never logged or written to disk.")
    server.serve_forever()


if __name__ == "__main__":
    main()