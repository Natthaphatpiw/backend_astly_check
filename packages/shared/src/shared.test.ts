import { describe, expect, it } from 'vitest';

import { PingResponseSchema, TEST_CATALOG, TestResultSchema, getTestDefinition } from './index';

const validResult = {
  testId: 'speaker',
  status: 'PASS',
  source: 'AUTOMATIC',
  confidence: 'high',
  score: 92,
  metrics: { snrDb: 31.4, thdPercent: 1.8, route: 'speaker', detected: true },
  hasReference: true,
  measuredAt: '2026-11-12T08:30:00.000Z',
};

describe('TestResultSchema', () => {
  it('accepts a complete measured result', () => {
    expect(TestResultSchema.parse(validResult)).toEqual(validResult);
  });

  it('rejects a status outside the six defined ones', () => {
    expect(TestResultSchema.safeParse({ ...validResult, status: 'OK' }).success).toBe(false);
  });

  it('rejects a score outside 0-100', () => {
    expect(TestResultSchema.safeParse({ ...validResult, score: 120 }).success).toBe(false);
  });

  it('rejects nested objects as metric values so probes stay flat and comparable', () => {
    const nested = { ...validResult, metrics: { bands: { low: 1 } } };
    expect(TestResultSchema.safeParse(nested).success).toBe(false);
  });
});

describe('TEST_CATALOG', () => {
  it('covers the 22 items of the reference report', () => {
    expect(TEST_CATALOG.filter((test) => test.inReferenceReport)).toHaveLength(22);
  });

  it('has unique ids', () => {
    const ids = TEST_CATALOG.map((test) => test.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('looks tests up by id', () => {
    expect(getTestDefinition('touchscreen')?.phase).toBe(2);
    expect(getTestDefinition('does_not_exist')).toBeUndefined();
  });
});

describe('PingResponseSchema', () => {
  it('accepts the documented shape', () => {
    const body = { ok: true, service: 'astly-check', time: '2026-11-12T08:30:00.000Z' };
    expect(PingResponseSchema.parse(body)).toEqual(body);
  });
});
