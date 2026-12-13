import mongoose, { Schema } from "mongoose";
import { BODIES, CONDITIONS, FUELS, TRANSMISSIONS, VEHICLE_TYPE_IDS } from "./taxonomy.js";

const { ObjectId } = Schema.Types;
const opts = { timestamps: true, versionKey: false } as const;

/* Expose `id` instead of `_id`, and never serialise secrets. */
function clean(schema: Schema, hidden: string[] = []) {
  schema.set("toJSON", {
    virtuals: true,
    transform: (_doc, ret: Record<string, unknown>) => {
      ret.id = String(ret._id);
      delete ret._id;
      for (const k of hidden) delete ret[k];
      return ret;
    },
  });
}

/* ── Identity ─────────────────────────────────────────────────────────── */
export const ROLES = ["customer", "vendor", "admin"] as const;
export type Role = (typeof ROLES)[number];
export const ADMIN_LEVELS = ["owner", "admin"] as const;
export type AdminLevel = (typeof ADMIN_LEVELS)[number];

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 160 },
  phone: { type: String, trim: true, maxlength: 30 },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ROLES, default: "customer", index: true },
  status: { type: String, enum: ["active", "suspended"], default: "active", index: true },
  vendor: { type: ObjectId, ref: "Vendor" },
  failedLogins: { type: Number, default: 0 },
  lockUntil: Date,
  lastLoginAt: Date,
  passwordChangedAt: Date,
  resetTokenHash: String,
  resetTokenExpires: Date,
  /** Only meaningful for role=admin. Owners manage the admin team; admins run the marketplace. */
  adminLevel: { type: String, enum: ADMIN_LEVELS },
  invitedBy: { type: ObjectId, ref: "User" },
  /** TOTP two-step verification. Secrets are AES-256-GCM encrypted; recovery codes are stored as SHA-256 hashes. */
  mfa: {
    enabled: { type: Boolean, default: false },
    secret: String,
    pendingSecret: String,
    pendingExpires: Date,
    lastStep: { type: Number, default: 0 }, // last accepted 30 s window: a code can't be replayed
    recovery: [String],
    enabledAt: Date,
  },
}, opts);
clean(userSchema, ["passwordHash", "resetTokenHash", "resetTokenExpires", "failedLogins", "lockUntil", "mfa"]);
export const User = mongoose.model("User", userSchema);
export type UserDoc = InstanceType<typeof User>;

const sessionSchema = new Schema({
  user: { type: ObjectId, ref: "User", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  family: { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true },
  revokedAt: Date,
  replacedAt: Date,
  userAgent: String,
  ip: String,
  lastUsedAt: Date,
  mfa: { type: Boolean, default: false }, // this session passed two-step verification
}, opts);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
clean(sessionSchema, ["tokenHash", "family"]);
export const Session = mongoose.model("Session", sessionSchema);

/** Single-use invitation to join the admin team. Only the SHA-256 of the token is stored. */
const adminInviteSchema = new Schema({
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 160, index: true },
  name: { type: String, trim: true, maxlength: 80 },
  level: { type: String, enum: ADMIN_LEVELS, default: "admin" },
  tokenHash: { type: String, required: true, unique: true },
  invitedBy: { type: ObjectId, ref: "User", required: true },
  invitedByName: String,
  expiresAt: { type: Date, required: true },
  acceptedAt: Date,
  acceptedBy: { type: ObjectId, ref: "User" },
  revokedAt: Date,
}, opts);
adminInviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 }); // tidy up a week after expiry
clean(adminInviteSchema, ["tokenHash"]);
export const AdminInvite = mongoose.model("AdminInvite", adminInviteSchema);

/* ── Dealerships ──────────────────────────────────────────────────────── */
export const VENDOR_STATUS = ["pending", "approved", "rejected", "suspended"] as const;
const vendorSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  owner: { type: ObjectId, ref: "User", required: true, index: true },
  status: { type: String, enum: VENDOR_STATUS, default: "pending", index: true },
  phone: { type: String, trim: true, maxlength: 30 },
  email: { type: String, trim: true, lowercase: true, maxlength: 160 },
  city: { type: String, trim: true, maxlength: 80 },
  address: { type: String, trim: true, maxlength: 240 },
  registrationNo: { type: String, trim: true, maxlength: 60 },
  description: { type: String, trim: true, maxlength: 2000 },
  commissionRate: { type: Number, min: 0, max: 0.5, default: 0.02 },
  statusReason: { type: String, maxlength: 500 },
  approvedAt: Date,
}, opts);
clean(vendorSchema);
export const Vendor = mongoose.model("Vendor", vendorSchema);

/* ── Inventory ────────────────────────────────────────────────────────── */
export const VEHICLE_STATUS = ["draft", "pending", "active", "reserved", "sold", "rejected"] as const;
export { BODIES, CONDITIONS, FUELS, TRANSMISSIONS, VEHICLE_TYPE_IDS };
const vehicleSchema = new Schema({
  vendor: { type: ObjectId, ref: "Vendor", required: true, index: true },
  stockNo: { type: String, trim: true, maxlength: 40 },
  vin: { type: String, trim: true, uppercase: true, maxlength: 40 },
  make: { type: String, required: true, trim: true, maxlength: 60 },
  model: { type: String, required: true, trim: true, maxlength: 80 },
  variant: { type: String, trim: true, maxlength: 80 },
  year: { type: Number, required: true, min: 1950, max: 2100 },
  type: { type: String, enum: VEHICLE_TYPE_IDS, default: "car" },
  condition: { type: String, enum: CONDITIONS, default: "Used" },
  bodyType: { type: String, enum: BODIES },
  // Only set for types they apply to (see taxonomy.ts): a bicycle has no fuel, gearbox or odometer.
  fuel: { type: String, enum: FUELS },
  transmission: { type: String, enum: TRANSMISSIONS },
  engineCc: { type: Number, min: 0, max: 100000 },
  mileage: { type: Number, min: 0 },
  color: { type: String, trim: true, maxlength: 40 },
  price: { type: Number, required: true, min: 0 },
  costPrice: { type: Number, min: 0, default: 0 },
  status: { type: String, enum: VEHICLE_STATUS, default: "draft", index: true },
  images: [{ type: String, maxlength: 600 }],
  /**
   * Attribution for any image that isn't the dealer's own, aligned by index with `images`.
   * Catalogue listings use freely-licensed photographs of the model rather than of the exact
   * unit, and those licences require the credit to be shown wherever the photo is — so it is
   * stored with the listing instead of being reconstructed at render time.
   */
  imageCredits: [{
    _id: false,
    index: { type: Number, min: 0 },
    author: { type: String, trim: true, maxlength: 160 },
    licence: { type: String, trim: true, maxlength: 60 },
    source: { type: String, trim: true, maxlength: 400 },
  }],
  /**
   * What the photos actually show, when they aren't the dealer's own:
   *   "model"        a photograph of this make and model, but not of this unit
   *   "similar"      a photograph of a comparable machine from the same maker
   *   "illustration" our drawn artwork, because no photo was available
   * Unset means the dealer's own photos. The listing page says which, so nobody assumes
   * they're looking at the vehicle in the yard.
   */
  photoBasis: { type: String, enum: ["model", "similar", "illustration"] },
  description: { type: String, trim: true, maxlength: 5000 },
  features: [{ type: String, trim: true, maxlength: 80 }],
  location: { type: String, trim: true, maxlength: 80 },
  moderationNote: { type: String, maxlength: 500 },
  views: { type: Number, default: 0 },
  listedAt: Date,
  soldAt: Date,
}, opts);
vehicleSchema.index({ make: "text", model: "text", variant: "text", description: "text" });
vehicleSchema.index({ status: 1, price: 1 });
vehicleSchema.index({ status: 1, type: 1, price: 1 });
clean(vehicleSchema);
export const Vehicle = mongoose.model("Vehicle", vehicleSchema);

/* ── CRM ──────────────────────────────────────────────────────────────── */
export const LEAD_STAGES = ["new", "contacted", "qualified", "test_drive", "negotiation", "won", "lost"] as const;
const noteSchema = new Schema({ text: { type: String, required: true, maxlength: 2000 }, by: { type: ObjectId, ref: "User" }, byName: String, at: { type: Date, default: Date.now } }, { _id: false });
const leadSchema = new Schema({
  vendor: { type: ObjectId, ref: "Vendor", index: true }, // null = house lead handled by the site owner
  vehicle: { type: ObjectId, ref: "Vehicle" },
  user: { type: ObjectId, ref: "User", index: true }, // the signed-in buyer who sent it, if any
  vehicleLabel: { type: String, maxlength: 160 },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, trim: true, lowercase: true, maxlength: 160 },
  phone: { type: String, trim: true, maxlength: 30 },
  source: { type: String, enum: ["website", "showroom", "marketplace", "walk-in", "phone", "referral", "other"], default: "website" },
  topic: { type: String, maxlength: 80 },
  stage: { type: String, enum: LEAD_STAGES, default: "new", index: true },
  message: { type: String, maxlength: 4000 },
  value: { type: Number, min: 0, default: 0 },
  preferredDate: Date,
  nextFollowUp: Date,
  lostReason: { type: String, maxlength: 300 },
  notes: [noteSchema],
}, opts);
clean(leadSchema);
export const Lead = mongoose.model("Lead", leadSchema);

export const APPT_TYPES = ["test_drive", "viewing", "delivery", "service"] as const;
const appointmentSchema = new Schema({
  vendor: { type: ObjectId, ref: "Vendor", required: true, index: true },
  lead: { type: ObjectId, ref: "Lead" },
  vehicle: { type: ObjectId, ref: "Vehicle" },
  customerName: { type: String, required: true, trim: true, maxlength: 80 },
  phone: { type: String, trim: true, maxlength: 30 },
  type: { type: String, enum: APPT_TYPES, default: "test_drive" },
  scheduledAt: { type: Date, required: true, index: true },
  durationMin: { type: Number, min: 15, max: 480, default: 45 },
  status: { type: String, enum: ["scheduled", "completed", "cancelled", "no_show"], default: "scheduled", index: true },
  notes: { type: String, maxlength: 1000 },
}, opts);
clean(appointmentSchema);
export const Appointment = mongoose.model("Appointment", appointmentSchema);

/* ── Sales & finance ──────────────────────────────────────────────────── */
export const SALE_STATUS = ["draft", "confirmed", "delivered", "cancelled"] as const;
const saleSchema = new Schema({
  vendor: { type: ObjectId, ref: "Vendor", required: true, index: true },
  vehicle: { type: ObjectId, ref: "Vehicle", required: true },
  lead: { type: ObjectId, ref: "Lead" },
  number: { type: String, unique: true },
  customer: {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    phone: { type: String, trim: true, maxlength: 30 },
    nic: { type: String, trim: true, maxlength: 20 },
    address: { type: String, trim: true, maxlength: 240 },
  },
  salePrice: { type: Number, required: true, min: 0 },
  discount: { type: Number, min: 0, default: 0 },
  tradeIn: { description: { type: String, maxlength: 200 }, value: { type: Number, min: 0, default: 0 } },
  financing: { provider: { type: String, maxlength: 80 }, amount: { type: Number, min: 0, default: 0 } },
  costAtSale: { type: Number, min: 0, default: 0 },
  commission: { type: Number, min: 0, default: 0 },
  status: { type: String, enum: SALE_STATUS, default: "draft", index: true },
  confirmedAt: Date,
  deliveredAt: Date,
  notes: { type: String, maxlength: 2000 },
}, opts);
clean(saleSchema);
export const Sale = mongoose.model("Sale", saleSchema);

const paymentSchema = new Schema({
  amount: { type: Number, required: true, min: 1 },
  method: { type: String, enum: ["cash", "bank_transfer", "card", "cheque", "lease", "other"], default: "bank_transfer" },
  reference: { type: String, maxlength: 80 },
  at: { type: Date, default: Date.now },
}, { _id: true });
const invoiceSchema = new Schema({
  vendor: { type: ObjectId, ref: "Vendor", required: true, index: true },
  sale: { type: ObjectId, ref: "Sale" },
  number: { type: String, unique: true },
  customer: { name: String, email: String, phone: String, address: String },
  items: [{ description: { type: String, required: true, maxlength: 200 }, qty: { type: Number, min: 1, default: 1 }, unitPrice: { type: Number, min: 0, required: true } }],
  taxRate: { type: Number, min: 0, max: 0.5, default: 0 },
  subtotal: { type: Number, default: 0 },
  tax: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  paid: { type: Number, default: 0 },
  payments: [paymentSchema],
  status: { type: String, enum: ["unpaid", "partial", "paid", "void"], default: "unpaid", index: true },
  issuedAt: { type: Date, default: Date.now },
  dueDate: Date,
  notes: { type: String, maxlength: 1000 },
}, opts);
invoiceSchema.pre("save", function () {
  this.subtotal = this.items.reduce((s, i) => s + (i.qty ?? 1) * i.unitPrice, 0);
  this.tax = Math.round(this.subtotal * (this.taxRate ?? 0));
  this.total = this.subtotal + this.tax;
  this.paid = this.payments.reduce((s, p) => s + p.amount, 0);
  if (this.status !== "void") this.status = this.paid <= 0 ? "unpaid" : this.paid >= this.total ? "paid" : "partial";
});
clean(invoiceSchema);
export const Invoice = mongoose.model("Invoice", invoiceSchema);

export const EXPENSE_CATEGORIES = ["reconditioning", "transport", "import_duty", "registration", "marketing", "rent", "salaries", "utilities", "other"] as const;
const expenseSchema = new Schema({
  vendor: { type: ObjectId, ref: "Vendor", required: true, index: true },
  vehicle: { type: ObjectId, ref: "Vehicle" },
  category: { type: String, enum: EXPENSE_CATEGORIES, default: "other" },
  amount: { type: Number, required: true, min: 0 },
  date: { type: Date, default: Date.now, index: true },
  description: { type: String, trim: true, maxlength: 300 },
}, opts);
clean(expenseSchema);
export const Expense = mongoose.model("Expense", expenseSchema);

const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
const Counter = mongoose.model("Counter", counterSchema);
export async function nextNumber(prefix: string): Promise<string> {
  const year = new Date().getFullYear();
  const c = await Counter.findOneAndUpdate({ _id: `${prefix}-${year}` }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return `${prefix}-${year}-${String(c.seq).padStart(4, "0")}`;
}

/* ── Platform ─────────────────────────────────────────────────────────── */
export const AI_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"] as const;
const settingSchema = new Schema({
  _id: { type: String, default: "global" },
  siteName: { type: String, default: "xauto.lk" },
  supportEmail: { type: String, default: "hello@xauto.lk" },
  defaultCommissionRate: { type: Number, min: 0, max: 0.5, default: 0.02 },
  autoApproveListings: { type: Boolean, default: false },
  ai: {
    enabled: { type: Boolean, default: false },
    encryptedKey: String,
    keyLast4: String,
    model: { type: String, enum: AI_MODELS, default: "claude-opus-5-5" },
    effort: { type: String, enum: ["low", "medium", "high"], default: "medium" },
    vendorAccess: { type: Boolean, default: true },
    updatedAt: Date,
  },
}, { versionKey: false, timestamps: true });
export const Setting = mongoose.model("Setting", settingSchema);
export async function getSettings() {
  return (await Setting.findById("global")) ?? (await Setting.create({ _id: "global" }));
}

const auditSchema = new Schema({
  actor: { type: ObjectId, ref: "User" },
  actorName: String,
  actorRole: String,
  action: { type: String, required: true, index: true },
  entity: String,
  entityId: String,
  summary: { type: String, maxlength: 500 },
  meta: Schema.Types.Mixed,
  ip: String,
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
auditSchema.index({ createdAt: -1 });
clean(auditSchema);
export const AuditLog = mongoose.model("AuditLog", auditSchema);

/* ── Agentic AI ───────────────────────────────────────────────────────── */
const conversationSchema = new Schema({
  owner: { type: ObjectId, ref: "User", required: true, index: true },
  scope: { type: String, enum: ["admin", "vendor"], required: true },
  vendor: { type: ObjectId, ref: "Vendor" },
  title: { type: String, maxlength: 120, default: "New conversation" },
  messages: { type: [Schema.Types.Mixed], default: [] }, // Anthropic message params, replayed verbatim
  status: { type: String, enum: ["idle", "running", "error"], default: "idle" },
  progress: [{ _id: false, tool: String, label: String, ok: Boolean, at: Date }], // live tool trace for the current turn
  lastError: String,
  runStartedAt: Date,
  runStartLen: Number,
  usage: { input: { type: Number, default: 0 }, output: { type: Number, default: 0 } },
}, opts);
clean(conversationSchema, ["messages"]);
export const Conversation = mongoose.model("Conversation", conversationSchema);

const agentActionSchema = new Schema({
  conversation: { type: ObjectId, ref: "Conversation", index: true },
  requestedBy: { type: ObjectId, ref: "User", required: true },
  scope: { type: String, enum: ["admin", "vendor"], required: true },
  vendor: { type: ObjectId, ref: "Vendor", index: true },
  type: { type: String, required: true },
  params: Schema.Types.Mixed,
  summary: { type: String, maxlength: 600 },
  status: { type: String, enum: ["pending", "executed", "rejected", "failed"], default: "pending", index: true },
  result: { type: String, maxlength: 1000 },
  decidedBy: { type: ObjectId, ref: "User" },
  decidedAt: Date,
}, opts);
clean(agentActionSchema);
export const AgentAction = mongoose.model("AgentAction", agentActionSchema);

/* ── Claude connector (OAuth 2.1 for the MCP server) ──────────────────── */
export const OAUTH_SCOPES = ["xauto:read", "xauto:write"] as const;
/** Clients registered through Dynamic Client Registration. Claude registers one per fresh connection, so unused ones expire. */
const oauthClientSchema = new Schema({
  clientId: { type: String, required: true, unique: true },
  secretEnc: String, // AES-GCM; only confidential clients have one
  secretExpiresAt: Number, // seconds since epoch, as RFC 7591 reports it
  issuedAt: Number,
  metadata: { type: Schema.Types.Mixed, required: true }, // client_name, redirect_uris, grant types… as registered
  expiresAt: Date, // set until the client completes a sign-in, then cleared
}, opts);
oauthClientSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const OAuthClient = mongoose.model("OAuthClient", oauthClientSchema);

/** One authorization request: waits for the user's decision on the consent screen, then carries the one-time code. */
const oauthGrantSchema = new Schema({
  requestId: { type: String, required: true, unique: true },
  clientId: { type: String, required: true },
  redirectUri: { type: String, required: true },
  codeChallenge: { type: String, required: true },
  scopes: [{ type: String, enum: OAUTH_SCOPES }],
  state: { type: String, maxlength: 1000 },
  resource: String,
  user: { type: ObjectId, ref: "User" },
  status: { type: String, enum: ["pending", "approved", "denied", "used"], default: "pending" },
  codeHash: { type: String, index: { unique: true, sparse: true } },
  codeExpiresAt: Date,
  connection: { type: ObjectId, ref: "OAuthConnection" },
  expiresAt: { type: Date, required: true },
}, opts);
oauthGrantSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const OAuthGrant = mongoose.model("OAuthGrant", oauthGrantSchema);

/** A user's live connection to a client: the current access + refresh token pair (hashed). Refresh tokens rotate. */
const oauthConnectionSchema = new Schema({
  user: { type: ObjectId, ref: "User", required: true, index: true },
  clientId: { type: String, required: true },
  clientName: { type: String, maxlength: 120 },
  scopes: [{ type: String, enum: OAUTH_SCOPES }],
  resource: { type: String, required: true },
  accessHash: { type: String, required: true, unique: true },
  accessExpiresAt: { type: Date, required: true },
  refreshHash: { type: String, required: true, unique: true },
  prevRefreshHash: { type: String, index: true }, // the rotated-out refresh token, to catch replays
  refreshExpiresAt: { type: Date, required: true },
  lastUsedAt: Date,
  revokedAt: Date,
}, opts);
oauthConnectionSchema.index({ refreshExpiresAt: 1 }, { expireAfterSeconds: 0 });
clean(oauthConnectionSchema, ["accessHash", "refreshHash", "prevRefreshHash"]);
export const OAuthConnection = mongoose.model("OAuthConnection", oauthConnectionSchema);
