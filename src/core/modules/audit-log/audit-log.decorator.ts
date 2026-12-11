import { SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

export const SKIP_AUDIT_KEY = 'skipAudit';
export const AUDIT_ACTION_KEY = 'auditAction';

export interface AuditActionMetadata {
  action: string;
  entity?: string;
}

/**
 * Opts out a route or controller from automatic audit logging.
 */
export const SkipAudit = () => SetMetadata(SKIP_AUDIT_KEY, true);

/**
 * Overrides the inferred semantic action and/or entity name for a route.
 */
export const AuditAction = (action: string, entity?: string) =>
  SetMetadata(AUDIT_ACTION_KEY, { action, entity } satisfies AuditActionMetadata);

/**
 * Attaches an `oldData` snapshot to the current HTTP request so the
 * global `AuditLogInterceptor` persists before/after state for diffs.
 */
export function attachAuditOldData(request: Request, oldData: unknown): void {
  (request as Request & { __auditOldData?: unknown }).__auditOldData = oldData;
}
