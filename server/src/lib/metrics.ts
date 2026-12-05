import mongoose from "mongoose";
import { AgentAction, Appointment, Expense, Invoice, Lead, Sale, User, Vehicle, Vendor } from "../models.js";

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const monthStart = (offset = 0) => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() + offset); return d; };
const countBy = async (model: mongoose.Model<any>, field: string, match: Record<string, unknown>) =>
  Object.fromEntries((await model.aggregate([{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }])).map((r) => [r._id, r.n]));

/** Last N calendar months (oldest first) of revenue / gross profit / units, from confirmed or delivered sales. */
async function salesSeries(match: Record<string, unknown>, months: number) {
  const from = monthStart(-(months - 1));
  const rows = await Sale.aggregate([
    { $match: { ...match, status: { $in: ["confirmed", "delivered"] }, confirmedAt: { $gte: from } } },
    { $group: {
      _id: { y: { $year: "$confirmedAt" }, m: { $month: "$confirmedAt" } },
      revenue: { $sum: { $subtract: ["$salePrice", "$discount"] } },
      profit: { $sum: { $subtract: [{ $subtract: ["$salePrice", "$discount"] }, "$costAtSale"] } },
      commission: { $sum: "$commission" },
      units: { $sum: 1 },
    } },
  ]);
  return Array.from({ length: months }, (_, i) => {
    const d = monthStart(-(months - 1) + i);
    const r = rows.find((x) => x._id.y === d.getFullYear() && x._id.m === d.getMonth() + 1);
    return { month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, revenue: r?.revenue ?? 0, profit: r?.profit ?? 0, commission: r?.commission ?? 0, units: r?.units ?? 0 };
  });
}

export async function vendorMetrics(vendorId: string, months = 12) {
  const v = oid(vendorId);
  const thisMonth = monthStart();
  const [inventory, stockValue, leads, newLeads, series, expensesMonth, upcoming, receivables, aging] = await Promise.all([
    countBy(Vehicle, "status", { vendor: v }),
    Vehicle.aggregate([{ $match: { vendor: v, status: { $in: ["draft", "pending", "active", "reserved"] } } }, { $group: { _id: null, retail: { $sum: "$price" }, cost: { $sum: "$costPrice" } } }]),
    countBy(Lead, "stage", { vendor: v }),
    Lead.countDocuments({ vendor: v, createdAt: { $gte: new Date(Date.now() - 7 * 864e5) } }),
    salesSeries({ vendor: v }, months),
    Expense.aggregate([{ $match: { vendor: v, date: { $gte: thisMonth } } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
    Appointment.find({ vendor: v, status: "scheduled", scheduledAt: { $gte: new Date(), $lte: new Date(Date.now() + 7 * 864e5) } })
      .sort({ scheduledAt: 1 }).limit(8).populate("vehicle", "make model year"),
    Invoice.aggregate([{ $match: { vendor: v, status: { $in: ["unpaid", "partial"] } } }, { $group: { _id: null, due: { $sum: { $subtract: ["$total", "$paid"] } }, n: { $sum: 1 } } }]),
    Vehicle.aggregate([{ $match: { vendor: v, status: "active", listedAt: { $ne: null } } }, { $group: { _id: null, avgDays: { $avg: { $divide: [{ $subtract: [new Date(), "$listedAt"] }, 864e5] } } } }]),
  ]);
  const cur = series[series.length - 1];
  const won = leads.won ?? 0, lost = leads.lost ?? 0;
  return {
    inventory, stockValue: stockValue[0]?.retail ?? 0, stockCost: stockValue[0]?.cost ?? 0,
    avgDaysInStock: Math.round(aging[0]?.avgDays ?? 0),
    leads, newLeadsThisWeek: newLeads, openLeads: Object.entries(leads).filter(([k]) => k !== "won" && k !== "lost").reduce((s, [, n]) => s + (n as number), 0),
    conversionRate: won + lost ? won / (won + lost) : 0,
    month: { revenue: cur.revenue, grossProfit: cur.profit, units: cur.units, expenses: expensesMonth[0]?.total ?? 0, netProfit: cur.profit - (expensesMonth[0]?.total ?? 0) },
    receivables: { due: receivables[0]?.due ?? 0, invoices: receivables[0]?.n ?? 0 },
    series, upcoming,
  };
}

export async function adminMetrics(months = 12) {
  const [users, vendors, vehicles, leads, houseNew, series, gmvAll, pendingActions, topVendors] = await Promise.all([
    countBy(User, "role", {}),
    countBy(Vendor, "status", {}),
    countBy(Vehicle, "status", {}),
    countBy(Lead, "stage", {}),
    Lead.countDocuments({ vendor: null, stage: "new" }),
    salesSeries({}, months),
    Sale.aggregate([{ $match: { status: { $in: ["confirmed", "delivered"] } } }, { $group: { _id: null, gmv: { $sum: { $subtract: ["$salePrice", "$discount"] } }, commission: { $sum: "$commission" }, units: { $sum: 1 } } }]),
    AgentAction.countDocuments({ status: "pending", scope: "admin" }),
    Sale.aggregate([
      { $match: { status: { $in: ["confirmed", "delivered"] }, confirmedAt: { $gte: monthStart(-2) } } },
      { $group: { _id: "$vendor", gmv: { $sum: { $subtract: ["$salePrice", "$discount"] } }, units: { $sum: 1 } } },
      { $sort: { gmv: -1 } }, { $limit: 5 },
      { $lookup: { from: "vendors", localField: "_id", foreignField: "_id", as: "v" } },
      { $project: { _id: 0, id: "$_id", name: { $first: "$v.name" }, gmv: 1, units: 1 } },
    ]),
  ]);
  return {
    users, vendors, vehicles, leads, houseNewLeads: houseNew,
    totals: { gmv: gmvAll[0]?.gmv ?? 0, commission: gmvAll[0]?.commission ?? 0, units: gmvAll[0]?.units ?? 0 },
    queues: { vendors: vendors.pending ?? 0, listings: vehicles.pending ?? 0, agentActions: pendingActions, houseLeads: houseNew },
    series, topVendors,
  };
}
