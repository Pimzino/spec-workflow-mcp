import { mkdir, readFile, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** A project with specs, reviews, tasks and logs, as an agent leaves it. */
export class Workspace {
  constructor(readonly folder: string) {}

  path(file: string): string {
    return join(this.folder, '.spec-workflow', ...file.split('/'));
  }

  async write(file: string, content: string, hoursAgo = 0): Promise<void> {
    await mkdir(dirname(this.path(file)), { recursive: true });
    await writeFile(this.path(file), content);
    const time = new Date(Date.now() - hoursAgo * 3_600_000);
    await utimes(this.path(file), time, time);
  }

  read(file: string): Promise<string> {
    return readFile(this.path(file), 'utf8');
  }

  async review(id: string, group: string, file: string, title: string, hoursAgo: number, more: object = {}): Promise<void> {
    const createdAt = new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
    const category = group === 'steering' ? 'steering' : 'spec';
    await this.write(`approvals/${group}/${id}.json`, JSON.stringify({ id, title, filePath: `.spec-workflow/${file}`, type: 'document', status: 'pending', createdAt, category, categoryName: group, ...more }));
  }

  /** A log with one new discovery and one that somebody decided on. */
  async discoveries(file: string, id: string, summary: string, evidence = 'Measured in src/checkout/form.test.ts:41'): Promise<void> {
    const at = new Date(Date.now() - 3_600_000).toISOString();
    await this.write(
      file,
      `# Implementation Log: Task 2\n\n**Summary:** ${summary}\n\n**Timestamp:** ${at}\n**Log ID:** ${id}\n\n---\n\n## Statistics\n\n- **Lines Added:** +80\n- **Lines Removed:** -3\n- **Files Changed:** 1\n- **Net Change:** 77\n\n## Discoveries\n\n#### 1. Cards need 3 seconds, not 500 ms\n- **Affects:** Requirements, 1\n- **Evidence:** ${evidence}\n- **Proposal:** Allow 3 seconds for the bank\n\n#### 2. The form exists already\n- **Affects:** Design\n- **Evidence:** src/shared/form.ts\n- **Proposal:** Reuse it\n- **Decision:** detail\n- **Decided:** ${at}\n\n## Files Modified\n- src/checkout/form.tsx\n`,
    );
  }

  async stored(group: string, id: string) {
    return JSON.parse(await this.read(`approvals/${group}/${id}.json`));
  }

  async seed(): Promise<void> {
    const requirements = (name: string) => `# Requirements: ${name}\n\n## Introduction\n\nCustomers finish their work without help from support.\n\n### Requirement 1: Response time\n\n1. WHEN a request is valid THEN the system SHALL respond quickly\n2. IF a service is unavailable THEN the system SHALL say so\n`;
    const task = (mark: string, id: string, text: string, file: string) =>
      `- [${mark}] ${id}. ${text}\n  - File: ${file}\n  - Keep the change small\n  - Purpose: Customers can pay\n  - _Leverage: src/shared/form.ts_\n  - _Requirements: 1.1_\n  - _Prompt: Role: Frontend developer | Task: ${text} | Success: Tests pass_\n`;
    await this.write('specs/checkout-redesign/requirements.md', requirements('Checkout redesign'), 90);
    await this.write('specs/checkout-redesign/design.md', '# Design\n\nOne page with three steps.\n', 60);
    await this.write(
      'specs/checkout-redesign/tasks.md',
      `# Tasks\n\n## Phase 1\n\n${task('x', '1', 'Create the payment table', 'src/db/payments.ts')}\n${task('-', '2', 'Build the payment form', 'src/checkout/form.tsx')}\n${task(' ', '3', 'Send the confirmation email', 'src/mail/confirm.ts')}\n- [ ] 4. Update the help page\n`,
      2,
    );
    await this.write('specs/gift-cards/requirements.md', requirements('Gift cards'), 30);
    await this.write('specs/gift-cards/design.md', '# Design: Gift cards\n\nA gift card has a code and a balance.\n\nThe code never expires.\n', 9);
    await this.write('specs/order-tracking/requirements.md', requirements('Order tracking'), 1);
    await this.write('archive/specs/old-login/requirements.md', requirements('Old login'), 900);
    await this.write('steering/product.md', '# Product\n\nA shop for small businesses.\n', 48);
    await this.write('steering/tech.md', '# Technology\n\nTypeScript and PostgreSQL.\n', 400);
    await this.write(
      'specs/checkout-redesign/Implementation Logs/task-1_20260101_abc.md',
      `# Implementation Log: Task 1\n\n**Summary:** Added the payment table and its migration\n\n**Timestamp:** ${new Date(Date.now() - 7_200_000).toISOString()}\n**Log ID:** abc-1\n\n---\n\n## Statistics\n\n- **Lines Added:** +120\n- **Lines Removed:** -8\n- **Files Changed:** 2\n- **Net Change:** 112\n\n## Files Modified\n- src/db/index.ts\n\n## Files Created\n- src/db/payments.ts\n\n---\n\n## Artifacts\n\n### API Endpoints\n\n#### POST /api/payments\n- **Purpose:** Create a payment\n- **Location:** src/api/payments.ts:12\n`,
    );
    await this.review('approval_1_order', 'order-tracking', 'specs/order-tracking/requirements.md', 'Order tracking: requirements', 1);
    await this.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9);
    await this.review('approval_3_product', 'steering', 'steering/product.md', 'Steering: product direction', 48);
  }
}
