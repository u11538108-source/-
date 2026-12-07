/**
 * Security Rules Specification Verification Matrix for إدارة الشقق
 * Maps the 12 "Dirty Dozen" adversarial payloads to expected PERMISSION_DENIED outcomes.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  actor: 'anonymous' | 'outsider' | 'worker_active' | 'worker_disabled' | 'manager_spoofed';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  { id: 1, name: 'Unauthenticated read on apartments', actor: 'anonymous', operation: 'get', path: 'apartments/apt_1', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Outsider self-registering as manager', actor: 'outsider', operation: 'create', path: 'users/outsider_uid', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Worker escalating own role to manager', actor: 'worker_active', operation: 'update', path: 'users/worker_uid', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Disabled worker reading apartments', actor: 'worker_disabled', operation: 'list', path: 'apartments', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Active worker reading bookings PII/prices', actor: 'worker_active', operation: 'list', path: 'bookings', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Active worker reading expenses', actor: 'worker_active', operation: 'list', path: 'expenses', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Active worker reading or deleting operationLogs', actor: 'worker_active', operation: 'delete', path: 'operationLogs/log_1', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Active worker creating or deleting a Place', actor: 'worker_active', operation: 'create', path: 'places/place_1', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Active worker injecting ghost field on apartment update', actor: 'worker_active', operation: 'update', path: 'apartments/apt_1', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Active worker altering apartment name during cleaning', actor: 'worker_active', operation: 'update', path: 'apartments/apt_1', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Client forging createdAt timestamp != request.time', actor: 'worker_active', operation: 'create', path: 'operationLogs/log_2', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Spoofed admin email with email_verified=false', actor: 'manager_spoofed', operation: 'get', path: 'bookings/book_1', expected: 'PERMISSION_DENIED' },
];
