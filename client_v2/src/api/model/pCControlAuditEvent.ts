import type { PCControlAuditEventFields } from './pCControlAuditEventFields';

export interface PCControlAuditEvent {
    time?: string;
    type?: string;
    actor?: string;
    user_id?: string;
    message?: string;
    fields?: PCControlAuditEventFields;
}
