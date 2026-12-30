import { type NextRequest, NextResponse } from "next/server"
import dbConnect from "@/lib/mongodb"
import Member from "@/models/Member"
import Trainer from "@/models/Trainer"
import WellnessPlan from "@/models/WellnessPlan"
import Payment from "@/models/Payment"
import { revenuePeriodStarts } from "@/lib/payments"
import { authenticateRequest } from "@/lib/auth"

export async function GET(request: NextRequest) {
  try {
    console.log('GET /api/admin/stats - Request received');
    console.log('GET /api/admin/stats - Cookies:', request.cookies.getAll());
    
    const user = await authenticateRequest(request);
    console.log('GET /api/admin/stats - User:', user);
    
    if (!user || user.role !== "super_admin") {
      console.log('GET /api/admin/stats - Auth failed. User:', user);
      return NextResponse.json({ 
        error: "Access denied",
        details: !user ? 'No user found' : `Invalid role: ${user.role}`,
        cookies: request.cookies.getAll().map(c => c.name)
      }, { status: 403 })
    }

    await dbConnect()

    const now = new Date()
    const { monthStart, quarterStart } = revenuePeriodStarts(now)
    const sumPayments = (match: Record<string, any>) =>
      Payment.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: "$amount" } } }])

    // Get all stats
    const [
      totalMembers,
      activeMembers,
      expiredMembers,
      totalTrainers,
      activeTrainers,
      totalPlans,
      totalRevenue,
      monthlyRevenue,
      quarterlyRevenue,
    ] = await Promise.all([
      Member.countDocuments(),
      // endDate: null matches both a missing and a null endDate
      Member.countDocuments({ $or: [{ endDate: { $gt: now } }, { endDate: null }] }),
      Member.countDocuments({ endDate: { $lte: now } }),
      Trainer.countDocuments(),
      Trainer.countDocuments({ isActive: true }),
      WellnessPlan.countDocuments(),
      // Revenue comes from payment records (see lib/payments.ts), not from members' latest amountPaid
      sumPayments({}),
      sumPayments({ paidAt: { $gte: monthStart } }),
      sumPayments({ paidAt: { $gte: quarterStart } }),
    ])

    const stats = {
      totalMembers,
      activeMembers,
      expiredMembers,
      totalTrainers,
      activeTrainers,
      totalPlans,
      totalRevenue: totalRevenue[0]?.total || 0,
      monthlyRevenue: monthlyRevenue[0]?.total || 0,
      quarterlyRevenue: quarterlyRevenue[0]?.total || 0,
    };

    console.log('GET /api/admin/stats - Stats calculated:', stats);
    return NextResponse.json(stats)
  } catch (error) {
    console.error("Get admin stats error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
