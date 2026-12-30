import mongoose, { Document, Schema } from "mongoose";
import { replaceDataUrls } from "@/lib/media";
import { recordPaymentForChange } from "@/lib/payments";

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

// ---- Payment history: record a Payment whenever a member is added or their payment changes ----
const PAYMENT_FIELDS = "name amountPaid startDate membershipType"

MemberSchema.pre("save", async function () {
  const doc = this as any
  doc.$locals.paymentBefore = doc.isNew
    ? null
    : doc.isModified("amountPaid") || doc.isModified("startDate")
      ? await (doc.constructor as any).findById(doc._id).select(PAYMENT_FIELDS).lean()
      : undefined // nothing payment-related changed
})

MemberSchema.post("save", async function (doc: any) {
  if (doc.$locals.paymentBefore === undefined) return
  await recordPaymentForChange(doc.$locals.paymentBefore, doc.toObject())
})

MemberSchema.pre(["findOneAndUpdate", "updateOne"], async function () {
  const q = this as any
  q._paymentBefore = await q.model.findOne(q.getQuery()).select(PAYMENT_FIELDS).lean()
})

MemberSchema.post(["findOneAndUpdate", "updateOne"], async function () {
  const q = this as any
  const before = q._paymentBefore
  if (!before) return
  const after = await q.model.findById(before._id).select(PAYMENT_FIELDS).lean()
  await recordPaymentForChange(before, after)
})

export default mongoose.models.Member || mongoose.model<IMember>("Member", MemberSchema);
