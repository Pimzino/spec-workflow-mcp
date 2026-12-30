import type { Dashboard } from './dashboard';

export const REQUIREMENTS = (title: string) => `# Requirements: ${title}

## Introduction

This feature makes checkout fast, accessible and **easy to trust** for every shopper.

## Requirements

1. WHEN the page opens THEN the system SHALL show the total within 500 ms
2. IF a field is invalid THEN the system SHALL explain how to fix it

| Event | Kept for |
|---|---|
| Refund | 7 years |
`;

const DESIGN = `# Design

\`\`\`mermaid
graph LR
  A[Page] --> B[API]
\`\`\`

- **Reuses:** \`FormField\`
`;

const TASKS = `# Tasks

## Phase 1: Foundation

- [x] 1. Set up the order schema
  - File: src/schema.ts
  - Create the tables
  - _Requirements: 1.1_
- [-] 2. Build the payment form
  - File: src/form.ts
  - Validate card details
  - _Leverage: src/shared/form.ts_
  - _Prompt: Role: Developer | Task: Build the form | Success: Tests pass_

## Phase 2: Finish

- [ ] 3. Send the confirmation email
  - File: src/mail.ts
  - Use the shared template
- [ ] 4. Write the end-to-end tests
  - Cover the happy path
`;

const LOG = `# Implementation Log: Task 1

**Summary:** Created the order tables

**Timestamp:** 2026-01-05T10:00:00.000Z
**Log ID:** 11111111-0000-4000-8000-000000000000

---

## Statistics

- **Lines Added:** +120
- **Lines Removed:** -8
- **Files Changed:** 1
- **Net Change:** 112

## Files Modified
- src/index.ts

## Files Created
- src/schema.ts

---

## Artifacts

### API Endpoints

#### POST /api/orders
- **Purpose:** Create an order
- **Location:** src/routes.ts:24
`;

/** One project in the middle of its work: four specs, three waiting reviews, tasks, a log and steering documents. */
export async function seedShop(dashboard: Dashboard, project = 'shop'): Promise<void> {
  const write = (file: string, content: string) => dashboard.write(project, file, content);
  await write('specs/checkout-redesign/requirements.md', REQUIREMENTS('Checkout redesign'));
  await write('specs/checkout-redesign/design.md', DESIGN);
  await write('specs/checkout-redesign/tasks.md', TASKS);
  await write('specs/checkout-redesign/Implementation Logs/task-1_20260105T1000_11111111.md', LOG);
  await write('specs/order-tracking/requirements.md', REQUIREMENTS('Order tracking'));
  await write('specs/gift-cards/requirements.md', REQUIREMENTS('Gift cards'));
  await write('specs/gift-cards/design.md', DESIGN);
  await write('specs/saved-addresses/requirements.md', REQUIREMENTS('Saved addresses'));
  await write('steering/product.md', '# Product\n\nAcme sells home goods.\n');
  await dashboard.requestApproval(project, { spec: 'order-tracking', doc: 'requirements', title: 'Order tracking requirements', hoursAgo: 1 });
  await dashboard.requestApproval(project, { spec: 'gift-cards', doc: 'design', title: 'Gift cards design', hoursAgo: 9 });
  await dashboard.requestApproval(project, { spec: 'steering', doc: 'product', title: 'Product steering document', hoursAgo: 48 });
}
