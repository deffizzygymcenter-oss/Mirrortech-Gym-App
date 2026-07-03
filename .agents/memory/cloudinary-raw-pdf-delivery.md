---
name: Cloudinary raw/PDF delivery
description: Why plain secure_url for raw-resource (PDF/ZIP) Cloudinary uploads returns 401/404, and the fix.
---

Cloudinary blocks unauthenticated public delivery of `resource_type: "raw"` uploads (PDFs, ZIPs, etc.) by default as an account-level security setting. The returned `secure_url` from a normal `upload`/`upload_stream` call will 401 when fetched directly, even with `access_mode: "public"` set on the upload — that param does not override the account restriction.

**Why:** Cloudinary added "restricted media types" as a default security posture to prevent using accounts as arbitrary file hosts. There's no per-upload API flag to bypass it; it requires either a dashboard setting change or signed delivery.

**How to apply:** Generate a signed download URL instead of using `secure_url` directly, via `cloudinary.utils.private_download_url(publicId, format, { resource_type: "raw", type: "upload" })`. Also do NOT pass `format` in the upload options for raw files — Cloudinary appends it to the stored `public_id` (e.g. `terms-<id>.pdf`), so pass the plain `folder/publicId` (no extension) to both the upload call and later to `private_download_url`, and let `private_download_url`'s `format` param add the extension only at signing/delivery time. Mismatching this causes "Resource not found" (404) even after fixing the 401.
