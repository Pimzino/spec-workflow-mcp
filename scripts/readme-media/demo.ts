import { createHash } from 'node:crypto';
import { utimes } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { Dashboard } from '../../e2e/helpers/dashboard';

/** The dashboard shows this path instead of the temporary folder, with the path mapping made for Docker. */
const SHOWN_ROOT = '/home/demo';
const HOUR = 3_600_000;
const start = Date.now();

const GIFT_CARDS = `# Gift cards

## Introduction

Shoppers can buy a gift card and send it by email. The receiver pays with the code at checkout. A gift card expires after 12 months.

## Requirements

### Requirement 1: Buy a gift card

**User story:** As a shopper, I want to send a gift card, so that a friend can choose a present.

1. WHEN the payment is complete THEN the shop SHALL send the code within one minute
2. IF the email address is invalid THEN the shop SHALL explain how to correct it

### Requirement 2: Pay with a gift card

1. WHEN a code is valid THEN the shop SHALL subtract its value from the total
2. IF the total is higher THEN the shop SHALL ask for a second payment
`;

const ORDER_TRACKING = `# Order tracking

## Overview

Customers follow a parcel on their order page. Carriers send updates, so the shop does not have to ask them.

## Architecture

\`\`\`mermaid
graph LR
  A[Carrier] --> B[Webhook]
  B --> C[(Orders)]
  C --> D[Order page]
\`\`\`

## Components

- **Webhook:** checks the signature and saves each update once
- **Order page:** shows the current step and the expected day

## Error handling

An update for an unknown parcel is stored and tried again after five minutes.
`;

const PLAIN = (title: string, text: string) => `# ${title}\n\n## Introduction\n\n${text}\n\n## Requirements\n\n1. WHEN the page opens THEN the shop SHALL show the result within 500 ms\n2. IF something fails THEN the shop SHALL say what to do next\n`;

export const ADDRESS_TASKS = [
  'Add the address table',
  'Create the address API',
  'Build the address form',
  'Show saved addresses at checkout',
  'Let customers choose a default address',
];

const SEARCH_TASKS = [
  'Create the search index',
  'Update the index when a product changes',
  'Build the search API',
  'Rank products in stock first',
  'Correct typing errors',
  'Add filters for size and colour',
  'Show suggestions while typing',
  'Measure searches without a result',
];

const WEBHOOK_TASKS = ['Store every webhook before it is sent', 'Try again after a failure', 'Sign each webhook', 'Show failed webhooks to the support team', 'Alert when a receiver is down'];
const CHECKOUT_TASKS = ['Combine address and payment on one page', 'Keep the basket after a declined card', 'Show the delivery day before payment', 'Remove the forced account', 'Test the checkout with a screen reader', 'Measure where shoppers leave'];

/** The markers of tasks.md, one character for each task, such as "xx-~ ". */
export function tasksFile(title: string, tasks: string[], markers: string): string {
  const half = Math.ceil(tasks.length / 2);
  const line = (task: string, i: number) =>
    `${i === 0 ? '## Phase 1: Foundation\n\n' : i === half ? '## Phase 2: Finish\n\n' : ''}- [${markers[i]}] ${i + 1}. ${task}\n  - File: src/${title.toLowerCase().replaceAll(' ', '-')}/step-${i + 1}.ts\n${markers[i] === '~' ? '  - _Blocked: Waiting for the word list of the shop team_\n' : ''}  - _Requirements: ${1 + (i % 2)}.${1 + (i % 2)}_\n  - _Prompt: Role: TypeScript developer | Task: ${task} | Restrictions: Keep the public API | Success: The tests pass_\n`;
  return `# Tasks: ${title}\n\n${tasks.map(line).join('\n')}`;
}

export function logFile(task: number, summary: string, added: number, removed: number, at: number, file: string): { name: string; content: string } {
  const id = `${String(task).padStart(4, '0')}${String(added).padStart(4, '0')}-0000-4000-8000-000000000000`;
  return {
    name: `task-${task}_${new Date(at).toISOString().slice(0, 16).replace(/[-:]/g, '')}_${id.slice(0, 8)}.md`,
    content: `# Implementation Log: Task ${task}\n\n**Summary:** ${summary}\n\n**Timestamp:** ${new Date(at).toISOString()}\n**Log ID:** ${id}\n\n---\n\n## Statistics\n\n- **Lines Added:** +${added}\n- **Lines Removed:** -${removed}\n- **Files Changed:** 2\n- **Net Change:** ${added - removed}\n\n## Files Modified\n- src/index.ts\n\n## Files Created\n- ${file}\n\n---\n\n## Artifacts\n\n### Functions\n\n#### ${file.split('/').pop()!.replace('.ts', '').replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}\n- **Purpose:** ${summary}\n- **Location:** ${file}:12\n- **Exported:** Yes\n`,
  };
}

type Decision = 'pending' | 'approved' | 'needs-revision';

/** A dashboard with three projects. An agent is connected to the first one. */
export async function startDemo(): Promise<Dashboard> {
  const demo = await Dashboard.create();
  // Not part of the options yet, because the folder is only known now
  Object.assign((demo as unknown as { env: Record<string, string> }).env, { SPEC_WORKFLOW_HOST_PATH_PREFIX: SHOWN_ROOT, SPEC_WORKFLOW_CONTAINER_PATH_PREFIX: demo.root });
  let count = 0;

  const put = async (project: string, file: string, content: string, hoursAgo: number) => {
    await demo.write(project, file, content);
    const at = new Date(start - hoursAgo * HOUR);
    await utimes(demo.path(project, ...file.split('/')), at, at);
    // The dashboard also looks at the folder when it shows the last change
    if (file.startsWith('specs/')) await utimes(demo.path(project, 'specs', file.split('/')[1]!), at, at);
  };

  async function document(project: string, spec: string, doc: string, title: string, content: string, hoursAgo: number, decision?: Decision) {
    const file = spec === 'steering' ? `steering/${doc}.md` : `specs/${spec}/${doc}.md`;
    await put(project, file, content, hoursAgo + 0.1);
    if (!decision) return;
    const id = `approval_${1_760_000_000_000 + ++count}_demo${count}`;
    const approval = {
      id, title, filePath: `.spec-workflow/${file}`, type: 'document', status: decision, createdAt: new Date(start - hoursAgo * HOUR).toISOString(),
      ...(decision !== 'pending' && { respondedAt: new Date(start - (hoursAgo - 0.05) * HOUR).toISOString(), response: 'Reviewed in the dashboard', documentVersion: createHash('sha256').update(content).digest('base64url') }),
      category: spec === 'steering' ? 'steering' : 'spec', categoryName: spec,
    };
    await put(project, `approvals/${spec}/${id}.json`, JSON.stringify(approval, null, 2), hoursAgo);
    if (decision !== 'approved') return;
    // The approved text. With it, a document stays approved while its tasks are ticked off
    const version = { version: 1, timestamp: approval.respondedAt!, trigger: 'approved', approvalId: id, approvalTitle: title };
    const folder = `approvals/${spec}/.snapshots/${doc}.md`;
    await put(project, `${folder}/snapshot-001.json`, JSON.stringify({ id, status: 'approved', content, fileStats: { size: content.length, lines: content.split('\n').length, lastModified: approval.createdAt }, ...version }), hoursAgo);
    await put(project, `${folder}/metadata.json`, JSON.stringify({ filePath: approval.filePath, currentVersion: 1, snapshots: [{ ...version, filename: 'snapshot-001.json' }] }), hoursAgo);
  }

  async function built(project: string, spec: string, title: string, text: string, tasks: string[], markers: string, hoursAgo: number) {
    await document(project, spec, 'requirements', `${title}: requirements`, PLAIN(title, text), hoursAgo + 60, 'approved');
    await document(project, spec, 'design', `${title}: design`, ORDER_TRACKING.replaceAll('Order tracking', title), hoursAgo + 40, 'approved');
    await document(project, spec, 'tasks', `${title}: tasks`, tasksFile(title, tasks, markers), hoursAgo, 'approved');
    const done = [...markers].filter((marker) => marker === 'x').length;
    for (let i = 0; i < done; i++) {
      const at = start - (hoursAgo + (done - i) * 3) * HOUR;
      const { name, content } = logFile(i + 1, `${tasks[i]}, with tests`, 48 + ((i * 67) % 210), 3 + ((i * 11) % 40), at, `src/${spec}/step-${i + 1}.ts`);
      await put(project, `specs/${spec}/Implementation Logs/${name}`, content, hoursAgo + (done - i) * 3);
    }
  }

  await document('acme-shop', 'gift-cards', 'requirements', 'Gift cards: requirements', GIFT_CARDS, 5, 'pending');
  await document('acme-shop', 'order-tracking', 'requirements', 'Order tracking: requirements', PLAIN('Order tracking', 'Customers see where their parcel is.'), 30, 'approved');
  await document('acme-shop', 'order-tracking', 'design', 'Order tracking: design', ORDER_TRACKING, 2, 'pending');
  await document('acme-shop', 'steering', 'product', 'Steering: product', '# Product\n\nAcme sells home goods online.\n\n## Goals\n\n- Checkout in under a minute\n- Usable for everyone\n', 1, 'pending');
  await document('acme-shop', 'steering', 'tech', 'Steering: technology', '# Technology\n\n- TypeScript and React\n- PostgreSQL\n', 300);
  await document('acme-shop', 'steering', 'structure', 'Steering: structure', '# Structure\n\n- `src/checkout`: checkout\n- `src/shared`: shared code\n', 300);
  await built('acme-shop', 'saved-addresses', 'Saved addresses', 'Customers save addresses and use them again.', ADDRESS_TASKS, 'xx-  ', 0.4);
  await built('acme-shop', 'product-search', 'Product search', 'Shoppers find a product by typing a few letters.', SEARCH_TASKS, 'xxx-~   ', 7);
  await built('acme-shop', 'webhook-delivery', 'Webhook delivery', 'Partners receive every change of an order.', WEBHOOK_TASKS, 'xxxx-', 9);
  await built('acme-shop', 'checkout-redesign', 'Checkout redesign', 'Shoppers pay on one page.', CHECKOUT_TASKS, 'xxxxxx', 52);
  await document('acme-shop', 'stock-alerts', 'requirements', 'Stock alerts: requirements', PLAIN('Stock alerts', 'Shoppers get an email when a product is back.'), 26, 'needs-revision');
  await document('acme-shop', 'wishlist', 'requirements', '', PLAIN('Wishlist', 'Shoppers keep products for later.'), 12);
  await document('acme-payments', 'refunds', 'requirements', 'Refunds: requirements', PLAIN('Refunds', 'Support refunds an order in one step.'), 20, 'pending');
  await built('acme-payments', 'fraud-checks', 'Fraud checks', 'Risky orders wait for a person.', SEARCH_TASKS.slice(0, 5), 'xxx- ', 28);
  await built('acme-app', 'push-messages', 'Push messages', 'Customers choose which messages they get.', CHECKOUT_TASKS.slice(0, 4), 'xxxx', 90);

  // The class of the product writes the project list, so the format is always the current one
  process.env.SPEC_WORKFLOW_HOME = demo.home;
  const { ProjectRegistry } = await import(pathToFileURL(join(import.meta.dirname, '../../dist/core/project-registry.js')).href);
  const registry = new ProjectRegistry();
  await registry.registerProject(`${SHOWN_ROOT}/acme-shop`, process.pid);
  await registry.addProject(`${SHOWN_ROOT}/acme-payments`);
  await registry.addProject(`${SHOWN_ROOT}/acme-app`);
  await demo.start();
  return demo;
}
