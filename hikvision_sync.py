"""
hikvision_sync.py
-----------------
Run this script on the local gym reception PC to sync member face photos
from your Render-hosted iSHIELD app directly into your Hikvision access
control device via ISAPI.

Requirements:
    pip install requests

Usage:
    python hikvision_sync.py
"""

import io
import json
import os
import requests
from requests.auth import HTTPDigestAuth

# ── Configuration ──────────────────────────────────────────────────────────────
def require_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"Required environment variable {name} is not set")
    return value


# Supply configuration through the process environment; never commit device or
# API credentials into this script.
RENDER_APP_URL = require_env("ISHIELD_API_URL").rstrip("/")
HIKVISION_IP = require_env("HIKVISION_IP")
HIKVISION_PORT = int(os.environ.get("HIKVISION_PORT", "80"))
HIKVISION_USERNAME = require_env("HIKVISION_USERNAME")
HIKVISION_PASSWORD = require_env("HIKVISION_PASSWORD")
FACE_LIBRARY_ID = os.environ.get("HIKVISION_FACE_LIBRARY_ID", "1")
# ───────────────────────────────────────────────────────────────────────────────


def fetch_sync_members():
    """Fetch members pending Hikvision sync from the Render API."""
    url = f"{RENDER_APP_URL}/api/hikvision/sync-data"
    resp = requests.get(url, timeout=15)
    resp.raise_for_status()
    data = resp.json()
    members = data.get("members", [])
    print(f"[sync] Fetched {len(members)} member(s) to sync.")
    return members


def download_image(url: str) -> bytes:
    """Download an image from a URL and return raw bytes."""
    resp = requests.get(url, timeout=20)
    resp.raise_for_status()
    return resp.content


def push_face_to_hikvision(member: dict, image_bytes: bytes) -> bool:
    """
    Upload a face photo to the Hikvision device using ISAPI multipart form.
    Returns True on success.
    """
    employee_no = member["employeeNo"]
    name = member["name"]

    device_url = (
        f"http://{HIKVISION_IP}:{HIKVISION_PORT}"
        f"/ISAPI/AccessControl/Snapshot/Face/Storage?faceLibType=blackFD&FDID={FACE_LIBRARY_ID}"
    )

    face_info = {
        "FaceInfo": {
            "employeeNo": employee_no,
            "faceLibType": "blackFD",
            "FDID": FACE_LIBRARY_ID,
            "name": name,
        }
    }

    files = {
        "FaceDataRecord": (None, json.dumps(face_info), "application/json"),
        "img": (f"{employee_no}.jpg", io.BytesIO(image_bytes), "image/jpeg"),
    }

    try:
        resp = requests.post(
            device_url,
            files=files,
            auth=HTTPDigestAuth(HIKVISION_USERNAME, HIKVISION_PASSWORD),
            timeout=30,
        )
        if resp.status_code == 200:
            print(f"  [ok] {name} ({employee_no}) → face uploaded to device.")
            return True
        else:
            print(f"  [err] {name} ({employee_no}) → HTTP {resp.status_code}: {resp.text[:200]}")
            return False
    except requests.RequestException as exc:
        print(f"  [err] {name} ({employee_no}) → request failed: {exc}")
        return False


def mark_synced(employee_no: str):
    """Notify the Render app that this member has been synced."""
    url = f"{RENDER_APP_URL}/api/hikvision/mark-synced"
    try:
        resp = requests.post(url, json={"employeeNo": employee_no}, timeout=10)
        if resp.ok:
            print(f"  [ok] {employee_no} marked as synced in app.")
        else:
            print(f"  [warn] Could not mark {employee_no} synced: {resp.status_code}")
    except requests.RequestException as exc:
        print(f"  [warn] mark-synced request failed for {employee_no}: {exc}")


def main():
    print("=== iSHIELD → Hikvision Face Sync ===\n")

    members = fetch_sync_members()
    if not members:
        print("Nothing to sync. All members are up to date.")
        return

    success_count = 0
    for member in members:
        photo_url = member.get("photoUrl")
        if not photo_url:
            print(f"  [skip] {member.get('name')} — no Cloudinary photo URL, skipping.")
            continue

        print(f"Syncing: {member['name']} ({member['employeeNo']})")
        try:
            image_bytes = download_image(photo_url)
        except Exception as exc:
            print(f"  [err] Failed to download photo: {exc}")
            continue

        ok = push_face_to_hikvision(member, image_bytes)
        if ok:
            mark_synced(member["employeeNo"])
            success_count += 1

    print(f"\n=== Done: {success_count}/{len(members)} member(s) synced successfully ===")


if __name__ == "__main__":
    main()
