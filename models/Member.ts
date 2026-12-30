import mongoose, { Document, Schema } from "mongoose";
import { replaceDataUrls } from "@/lib/media";

export interface IMember extends Document {
  name: string;
  email: string;
  phone?: string;
  membershipType: string;
  startDate: Date;
  endDate?: Date;
  photo?: string; // Single photo field for compatibility
  photoFront?: string; // URL to Cloudinary or similar
  photoBack?: string;  // URL to Cloudinary or similar
  galleryPhotos?: string[];
  amountPaid?: number;
  amountBalance?: number;
  createdAt: Date;
  updatedAt: Date;
}

const MemberSchema = new Schema<IMember>(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    phone: { type: String },
    membershipType: { type: String, required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date },
    photo: { type: String }, // Single photo field
    photoFront: { type: String },
    photoBack: { type: String },
    galleryPhotos: [{ type: String }],
    amountPaid: { type: Number, default: 0 },
    amountBalance: { type: Number, default: 0, required: false },
  },
  { timestamps: true }
);

const PHOTO_FIELDS = ["photo", "photoFront", "photoBack"]
const PHOTO_FOLDER = "rzone/members"

// Upload any base64 photos to Cloudinary before saving, so the database only stores image URLs.
async function uploadPhotosIn(target: Record<string, any> | null | undefined) {
  if (!target) return
  await replaceDataUrls(target, PHOTO_FIELDS, PHOTO_FOLDER)
  if (Array.isArray(target.galleryPhotos)) {
    const gallery: Record<string, any> = { ...target.galleryPhotos }
    await replaceDataUrls(gallery, Object.keys(gallery), PHOTO_FOLDER)
    target.galleryPhotos = target.galleryPhotos.map((_: unknown, i: number) => gallery[i])
  }
}

MemberSchema.pre("save", async function () {
  await uploadPhotosIn(this as any)
})

MemberSchema.pre(["findOneAndUpdate", "updateOne"], async function () {
  const update = this.getUpdate() as Record<string, any> | null
  if (!update) return
  await uploadPhotosIn(update)
  await uploadPhotosIn(update.$set)
})

export default mongoose.models.Member || mongoose.model<IMember>("Member", MemberSchema);
