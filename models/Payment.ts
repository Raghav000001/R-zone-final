import mongoose, { Document, Schema } from "mongoose";

// One record per payment received from a member. Revenue stats are computed from these,
// so editing/renewing a member no longer erases earlier payments.
export interface IPayment extends Document {
  member: mongoose.Types.ObjectId;
  memberName: string;
  amount: number; // can be negative for a correction that lowers a previously entered amount
  type: "new" | "renewal" | "adjustment" | "backfill";
  paidAt: Date;
  membershipType?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentSchema = new Schema<IPayment>(
  {
    member: { type: Schema.Types.ObjectId, ref: "Member", required: true, index: true },
    memberName: { type: String, required: true },
    amount: { type: Number, required: true },
    type: { type: String, enum: ["new", "renewal", "adjustment", "backfill"], required: true },
    paidAt: { type: Date, required: true, index: true },
    membershipType: { type: String },
  },
  { timestamps: true }
);

export default mongoose.models.Payment || mongoose.model<IPayment>("Payment", PaymentSchema);
