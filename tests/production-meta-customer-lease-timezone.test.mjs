import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createMetaCustomerProcessor } from '../src/lib/meta-customer-processing.mjs';
import { WorkspaceError } from '../src/lib/workspace-policy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = rel => readFileSync(path.join(root, rel), 'utf8');

test('all WebhookEvent leaseExpiresAt SQL reads, writes, and parameterized comparisons use timestamptz casts without altering column types', () => {
  const expectedCastFiles = [
    ['src/lib/meta-customer-processing.mjs', ['"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"', '"leaseExpiresAt"=$3::timestamptz', '"leaseExpiresAt">$6::timestamptz', '"leaseExpiresAt"<=$1::timestamptz']],
    ['src/lib/meta-customer-outbound.mjs', ['$7::timestamptz', '"leaseExpiresAt"=$5::timestamptz']],
    ['src/lib/meta-customer-inbox-review.mjs', ['"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"', '"leaseExpiresAt"=$4::timestamptz']],
    ['src/lib/meta-employee-intake.mjs', ['"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"', 'e."leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
    ['src/lib/company-channel-kyc.mjs', ['"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"', 'e."leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
    ['src/lib/company-channel-routing.mjs', ['"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
    ['src/lib/worker-channel-identity.mjs', ['"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
    ['src/lib/meta-customer-app-projection.mjs', ["jsonb_build_object('leaseExpiresAt',e.\"leaseExpiresAt\"::timestamptz)", '"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
    ['src/lib/meta-customer-template-send.mjs', ['"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
    ['src/lib/meta-kyc-identity.mjs', ['"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
    ['src/lib/meta-kyc-rejection-policy.mjs', ['"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
    ['src/lib/meta-kyc-context-feedback.mjs', ['e."leaseExpiresAt"::timestamptz AS "feedbackSourceLeaseExpiresAt"']],
    ['src/lib/meta-kyc-context-outbound.mjs', ['e."leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
    ['src/lib/meta-kyc-expiry-feedback.mjs', ['e."leaseExpiresAt"::timestamptz AS "feedbackSourceLeaseExpiresAt"']],
    ['src/lib/meta-own-company-policy.mjs', ['e."leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
    ['src/lib/office-chat-store.mjs', ['"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"']],
  ];
  for (const [rel, fragments] of expectedCastFiles) {
    const src = readSrc(rel);
    for (const fragment of fragments) {
      assert.ok(src.includes(fragment), `${rel} must include ${fragment}`);
    }
  }
});

test('processor preserves active preexisting lease, reclaims expired lease once under concurrency, and binds timestamptz on claim/finish/recover', async () => {
  const nowMs = Date.parse('2026-12-02T15:00:00.000Z');
  const activeId = 'customer_webhook_' + 'a'.repeat(64);
  const expiredId = 'customer_webhook_' + 'b'.repeat(64);
  const events = new Map([
    [activeId, {
      id: activeId,
      projectId: 'project-1',
      provider: 'meta-customer-v1',
      status: 'PENDING',
      payload: { channelId: 'channel-1', payloadDigest: '1'.repeat(64) },
      leaseToken: 'legacy-active-token',
      leaseExpiresAt: new Date(nowMs + 60000),
      outcome: null,
      attempts: 1,
      lastError: null,
      updatedAt: new Date(nowMs - 1000),
    }],
    [expiredId, {
      id: expiredId,
      projectId: 'project-1',
      provider: 'meta-customer-v1',
      status: 'PENDING',
      payload: { channelId: 'channel-1', payloadDigest: '2'.repeat(64) },
      leaseToken: 'legacy-expired-token',
      leaseExpiresAt: new Date(nowMs - 5000),
      outcome: null,
      attempts: 1,
      lastError: null,
      updatedAt: new Date(nowMs - 120000),
    }],
  ]);
  const sqlLog = [];
  let sends = 0;
  let effects = 0;
  const connect = async () => ({
    release() {},
    async query(sql, params = []) {
      sqlLog.push(sql);
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql.startsWith('SET LOCAL')) return { rows: [], rowCount: 0 };
      if (sql.includes('FROM public."WebhookEvent" WHERE id=$1 AND provider=$2 FOR UPDATE')) {
        assert.ok(sql.includes('"leaseExpiresAt"::timestamptz AS "leaseExpiresAt"'));
        const row = events.get(params[0]);
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      if (sql.startsWith('UPDATE public."WebhookEvent" SET "leaseToken"=$2,"leaseExpiresAt"=$3::timestamptz')) {
        const row = events.get(params[0]);
        row.leaseToken = params[1];
        row.leaseExpiresAt = params[2];
        row.attempts += 1;
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('UPDATE public."WebhookEvent" SET status=\'PROCESSED\'')) {
        assert.ok(sql.includes('"leaseExpiresAt">$6::timestamptz'));
        const row = events.get(params[0]);
        if (row.status === 'PENDING' && row.leaseToken === params[2] && row.leaseExpiresAt.getTime() > params[5].getTime()) {
          row.status = 'PROCESSED';
          row.outcome = JSON.parse(params[3]);
          row.leaseToken = null;
          row.leaseExpiresAt = null;
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (sql.startsWith('SELECT id FROM public."WebhookEvent" WHERE provider=$4')) {
        assert.ok(sql.includes('"leaseExpiresAt"<=$1::timestamptz'));
        const cutoff = params[0].getTime();
        const due = [...events.values()].filter(r => r.status === 'PENDING' && (!r.leaseToken || r.leaseExpiresAt.getTime() <= cutoff));
        return { rows: due.map(r => ({ id: r.id })), rowCount: due.length };
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
  });

  const dispatch = async () => {
    effects += 1;
    return { businessApplied: true, kind: 'HELP', receiptId: 'r-1', identityStatus: 'VERIFIED', reply: { type: 'text', body: 'ok' } };
  };
  const outbound = {
    send: async () => {
      sends += 1;
      return { replySent: false, state: 'SEND_UNKNOWN' };
    },
    observeStatus: async () => {},
  };

  const processor = createMetaCustomerProcessor({ connect, dispatch, outbound, now: () => nowMs });

  // Active preexisting lease stays busy with 0 sends/effects
  const activeResult = await processor.process(activeId);
  assert.deepEqual(activeResult, { busy: true, eventId: activeId });
  assert.equal(sends, 0);
  assert.equal(effects, 0);

  // Concurrent race on recently expired (-5s) preexisting lease: 1 claim, 1 busy, 1 effect, 1 send
  let announce, release;
  const claimed = new Promise(resolve => { announce = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const holder = createMetaCustomerProcessor({
    connect,
    dispatch,
    outbound,
    now: () => nowMs,
    afterClaim: async () => { announce(); await gate; },
  });
  const firstRun = holder.process(expiredId);
  await claimed;
  const contender = await processor.process(expiredId);
  assert.deepEqual(contender, { busy: true, eventId: expiredId });
  assert.equal(sends, 0);
  assert.equal(effects, 0);
  release();
  const completed = await firstRun;
  assert.equal(completed.processed, true);
  assert.equal(completed.replyState, 'SEND_UNKNOWN');
  assert.equal(effects, 1);
  assert.equal(sends, 1);

  // Replay is terminal done:true without repeating send
  assert.equal((await processor.process(expiredId)).done, true);
  assert.equal(sends, 1);

  // recover() skips active preexisting lease when only activeId remains pending
  const rec = await processor.recover({ limit: 5 });
  assert.equal(rec.checked, 0);
  assert.equal(sends, 1);
  assert.ok(sqlLog.some(s => s.includes('"leaseExpiresAt"<=$1::timestamptz')));
  assert.ok(WorkspaceError);
});
