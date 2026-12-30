import Payment from "@/models/Payment"

// A member only stores their latest amountPaid/startDate, so we derive payments from changes:
//  - new member with amountPaid > 0                  -> "new" payment of amountPaid
//  - startDate moved forward by >= 7 days            -> "renewal" payment of the new amountPaid
//  - otherwise amountPaid changed                    -> "adjustment" of the difference (may be negative)
// Small startDate edits (typo fixes) are not treated as renewals.
const RENEWAL_MIN_SHIFT_MS = 7 * 24 * 60 * 60 * 1000

export interface MemberPaymentState {
  _id: any
  name?: string
  amountPaid?: number
  startDate?: Date | string
  membershipType?: string
}

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0)
const time = (v: unknown) => (v ? new Date(v as any).getTime() : NaN)

export function paymentForChange(
  before: MemberPaymentState | null,
  after: MemberPaymentState | null,
): { amount: number; type: "new" | "renewal" | "adjustment" } | null {
  if (!after) return null
  const newAmount = num(after.amountPaid)
  if (!before) return newAmount > 0 ? { amount: newAmount, type: "new" } : null

  const oldAmount = num(before.amountPaid)
  const shift = time(after.startDate) - time(before.startDate)
  if (shift >= RENEWAL_MIN_SHIFT_MS && newAmount > 0) return { amount: newAmount, type: "renewal" }
  if (newAmount !== oldAmount) return { amount: newAmount - oldAmount, type: "adjustment" }
  return null
}

/** Record the payment implied by a member change. Never throws: a member save must not fail because of this. */
export async function recordPaymentForChange(
  before: MemberPaymentState | null,
  after: MemberPaymentState | null,
): Promise<void> {
  try {
    const p = paymentForChange(before, after)
    if (!p || !after) return
    await Payment.create({
      member: after._id,
      memberName: after.name || "Unknown",
      amount: p.amount,
      type: p.type,
      paidAt: new Date(),
      membershipType: after.membershipType,
    })
  } catch (error) {
    console.error("[payments] failed to record payment", error)
  }
}

/** Start of the current month and quarter in India time (the gym's timezone), as UTC Dates. */
export function revenuePeriodStarts(now = new Date()) {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000
  const ist = new Date(now.getTime() + IST_OFFSET_MS)
  const y = ist.getUTCFullYear()
  const m = ist.getUTCMonth()
  const toUtc = (year: number, month: number) => new Date(Date.UTC(year, month, 1) - IST_OFFSET_MS)
  return { monthStart: toUtc(y, m), quarterStart: toUtc(y, Math.floor(m / 3) * 3) }
}
