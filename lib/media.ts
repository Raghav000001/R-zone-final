// Server-side helper: turn base64 data URLs into Cloudinary images before they are saved to MongoDB.
// Storing base64 in the database makes every API response that includes members/trainers huge
// (that is what used up the Vercel "Fast Origin Transfer" quota).
import { v2 as cloudinary } from "cloudinary"

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
  // Vercel has the key stored as CLOUDINARY_API; accept either name.
  api_key: process.env.CLOUDINARY_API_KEY || process.env.CLOUDINARY_API,
  api_secret: process.env.CLOUDINARY_API_SECRET,
})

export function isDataUrl(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("data:")
}

/** Upload a base64 data URL; returns the https URL. Throws on failure. */
export async function uploadDataUrl(dataUrl: string, folder: string): Promise<string> {
  const result = await cloudinary.uploader.upload(dataUrl, {
    folder,
    resource_type: "image",
  })
  return result.secure_url
}

/**
 * Replace any base64 values in the given fields of `obj` with Cloudinary URLs (mutates obj).
 * If an upload fails, the base64 value is kept so the save still succeeds, and the error is logged.
 */
export async function replaceDataUrls(
  obj: Record<string, any> | null | undefined,
  fields: string[],
  folder: string,
): Promise<void> {
  if (!obj) return
  await Promise.all(
    fields.map(async (field) => {
      const value = obj[field]
      if (!isDataUrl(value)) return
      try {
        obj[field] = await uploadDataUrl(value, folder)
      } catch (error) {
        console.error(`[media] Cloudinary upload failed for ${field}; keeping base64`, error)
      }
    }),
  )
}
