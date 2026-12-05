// Shared constants. Owner: B. Final: do not change without updating ARCHITECTURE.md.
export const ROLES = ['FACULTY', 'HOD', 'PRINCIPAL', 'ADMIN'];          // approver roles
export const NOTIFY_TARGETS = ['SUBMITTER', ...ROLES];
export const FIELD_TYPES = ['text', 'number', 'date', 'select', 'textarea', 'email'];
export const STEP_TYPES = ['approval', 'status_update', 'notify'];
export const OPS = ['>', '<', '>=', '<=', '==', '!='];
export const USER_ROLES = ['STUDENT', ...ROLES];                       // signed-in account roles
export const STAFF_ROLES = ['FACULTY', 'HOD', 'PRINCIPAL'];             // inbox for their own steps only
