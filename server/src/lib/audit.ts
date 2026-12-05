import type { Request } from "express";
import { AuditLog } from "../models.js";

export async function audit(req: Request, action: string, entity: string, entityId: unknown, summary: string, meta?: Record<string, unknown>) {
  try {
    await AuditLog.create({
      actor: req.user?._id, actorName: req.user?.name, actorRole: req.user?.role,
      action, entity, entityId: entityId == null ? undefined : String(entityId), summary, meta, ip: req.ip,
    });
  } catch (err) {
    console.error("audit write failed", err); // never block the business action on the audit trail
  }
}
