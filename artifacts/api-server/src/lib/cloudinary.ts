import { v2 as cloudinary } from "cloudinary";

let configured = false;

export function getCloudinary() {
  if (!configured) {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      throw new Error(
        "Cloudinary not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET environment variables."
      );
    }

    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
    configured = true;
  }
  return cloudinary;
}

export function isCloudinaryConfigured(): boolean {
  return !!(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
}

/**
 * Upload a base64-encoded image to Cloudinary.
 * Returns the secure URL, or null if Cloudinary is not configured.
 * @param base64 - raw base64 string (no data: URI prefix) or data URI
 * @param publicId - optional stable public_id (e.g. "members/EMP001")
 */
export async function uploadToCloudinary(
  base64: string,
  publicId?: string,
  folder = "deffizzy-gym/members"
): Promise<{ url: string; publicId: string } | null> {
  if (!isCloudinaryConfigured()) return null;

  const cld = getCloudinary();
  const dataUri = base64.startsWith("data:")
    ? base64
    : `data:image/jpeg;base64,${base64}`;

  const result = await cld.uploader.upload(dataUri, {
    folder,
    public_id: publicId,
    overwrite: true,
    resource_type: "image",
    transformation: [
      { width: 800, height: 800, crop: "limit" },
      { quality: "auto:good" },
      { fetch_format: "auto" },
    ],
  });

  return { url: result.secure_url, publicId: result.public_id };
}

/**
 * Upload a raw file buffer (e.g. a generated PDF) to Cloudinary.
 * Returns a signed, publicly-fetchable download URL (Cloudinary blocks
 * unauthenticated delivery of raw/PDF resources by default, so we sign it),
 * or null if Cloudinary is not configured.
 */
export async function uploadRawToCloudinary(
  buffer: Buffer,
  publicId: string,
  folder = "deffizzy-gym/terms"
): Promise<{ url: string; publicId: string } | null> {
  if (!isCloudinaryConfigured()) return null;

  const cld = getCloudinary();
  const fullPublicId = `${folder}/${publicId}`;
  await new Promise<void>((resolve, reject) => {
    const stream = cld.uploader.upload_stream(
      { folder, public_id: publicId, overwrite: true, resource_type: "raw" },
      (error) => {
        if (error) return reject(error);
        resolve();
      }
    );
    stream.end(buffer);
  });

  const url = getSignedPdfUrl(fullPublicId);
  return { url, publicId: fullPublicId };
}

/**
 * Generate a signed, authenticated download URL for a previously-uploaded
 * raw PDF resource. Cloudinary restricts unauthenticated delivery of
 * raw/PDF/ZIP resources by default; signing the URL with the API secret
 * bypasses that restriction without needing dashboard configuration.
 */
export function getSignedPdfUrl(fullPublicId: string): string {
  const cld = getCloudinary();
  return cld.utils.private_download_url(fullPublicId, "pdf", {
    resource_type: "raw",
    type: "upload",
  });
}
