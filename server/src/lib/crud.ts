import type { Request, Router } from "express";
import type { Model } from "mongoose";
import type { ZodType } from "zod";
import { audit } from "./audit.js";
import { assertId, escapeRegex, notFound, paging, parse } from "./http.js";

interface CrudOptions<C, U> {
  path: string;
  label: string;
  model: Model<any>;
  create: ZodType<C>;
  update: ZodType<U>;
  /** Fields matched by the ?q= search box. */
  search: string[];
  /** Extra filter for every query, e.g. { vendor: req.vendorId } so tenants never see each other's data. */
  scope: (req: Request) => Record<string, unknown>;
  populate?: string | { path: string; select: string }[];
  sort?: Record<string, 1 | -1>;
  statusField?: string;
  beforeCreate?: (req: Request, data: C) => Promise<Record<string, unknown>> | Record<string, unknown>;
  beforeUpdate?: (req: Request, doc: any, data: U) => Promise<void> | void;
  canDelete?: (doc: any) => string | null;
  /** Runs once the document is gone — for cleaning up what it owned, e.g. uploaded photos. */
  afterDelete?: (doc: any) => Promise<void> | void;
}

/** Standard list / get / create / update / delete endpoints with tenant scoping and an audit trail. */
export function crud<C extends object, U extends object>(router: Router, o: CrudOptions<C, U>) {
  const populate = (q: any) => (o.populate ? q.populate(o.populate) : q);

  router.get(o.path, async (req, res) => {
    const p = parse(paging, req.query);
    const filter: Record<string, unknown> = { ...o.scope(req) };
    if (p.status && p.status !== "all") filter[o.statusField ?? "status"] = p.status;
    if (p.q) { const rx = new RegExp(escapeRegex(p.q), "i"); filter.$or = o.search.map((f) => ({ [f]: rx })); }
    const [items, total] = await Promise.all([
      populate(o.model.find(filter).sort(o.sort ?? { createdAt: -1 }).skip((p.page - 1) * p.limit).limit(p.limit)),
      o.model.countDocuments(filter),
    ]);
    res.json({ items, total, page: p.page, pages: Math.max(1, Math.ceil(total / p.limit)) });
  });

  router.get(`${o.path}/:id`, async (req, res) => {
    const doc = await populate(o.model.findOne({ _id: assertId(req.params.id, o.label), ...o.scope(req) }));
    if (!doc) throw notFound(o.label);
    res.json({ item: doc });
  });

  router.post(o.path, async (req, res) => {
    const data = parse(o.create, req.body);
    const extra = o.beforeCreate ? await o.beforeCreate(req, data) : {};
    const doc = await o.model.create({ ...data, ...extra, ...o.scope(req) });
    await audit(req, `${o.label.toLowerCase()}.create`, o.label, doc._id, `Created ${o.label.toLowerCase()}`);
    res.status(201).json({ item: await populate(o.model.findById(doc._id)) });
  });

  router.patch(`${o.path}/:id`, async (req, res) => {
    const doc = await o.model.findOne({ _id: assertId(req.params.id, o.label), ...o.scope(req) });
    if (!doc) throw notFound(o.label);
    const data = parse(o.update, req.body);
    if (o.beforeUpdate) await o.beforeUpdate(req, doc, data);
    doc.set(data);
    await doc.save();
    await audit(req, `${o.label.toLowerCase()}.update`, o.label, doc._id, `Updated ${o.label.toLowerCase()}`, { fields: Object.keys(data) });
    res.json({ item: await populate(o.model.findById(doc._id)) });
  });

  router.delete(`${o.path}/:id`, async (req, res) => {
    const doc = await o.model.findOne({ _id: assertId(req.params.id, o.label), ...o.scope(req) });
    if (!doc) throw notFound(o.label);
    const blocked = o.canDelete?.(doc);
    if (blocked) { res.status(409).json({ error: { code: "conflict", message: blocked } }); return; }
    await doc.deleteOne();
    await o.afterDelete?.(doc);
    await audit(req, `${o.label.toLowerCase()}.delete`, o.label, doc._id, `Deleted ${o.label.toLowerCase()}`);
    res.json({ ok: true });
  });
}
