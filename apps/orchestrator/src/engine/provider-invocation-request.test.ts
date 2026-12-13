import { describe, expect, it } from 'vitest';
import { createInvocationRequestHash } from './provider-invocation-request.js';

const base = {
  creatorId: 'creator-a',
  connectionId: 'connection-a',
  providerId: 'github',
  capabilityId: 'github.repository.read',
  input: { owner: 'example', repo: 'project' },
};

describe('canonical invocation request hashing', () => {
  it('is stable regardless of object key insertion order', () => {
    const first = createInvocationRequestHash(base);
    const second = createInvocationRequestHash({
      ...base,
      input: { repo: 'project', owner: 'example' },
    });
    expect(first).toBe(second);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
  });

  it('uses locale-independent ordering for mixed-case and Unicode keys', () => {
    const first = createInvocationRequestHash({
      ...base,
      input: { 'ä-key': 1, Z: 2, a: 3, 'Ω-key': 4 },
    });
    const second = createInvocationRequestHash({
      ...base,
      input: { 'Ω-key': 4, a: 3, Z: 2, 'ä-key': 1 },
    });
    expect(first).toBe(second);
  });

  it('binds the digest to Creator, connection, provider, capability, and input', () => {
    const original = createInvocationRequestHash(base);
    expect(createInvocationRequestHash({ ...base, creatorId: 'creator-b' })).not.toBe(original);
    expect(createInvocationRequestHash({ ...base, connectionId: 'connection-b' })).not.toBe(original);
    expect(createInvocationRequestHash({ ...base, input: { owner: 'example', repo: 'other' } })).not.toBe(original);
    expect(createInvocationRequestHash({ ...base, capabilityId: 'github.issue.read' })).not.toBe(original);
  });

  it('rejects capability/provider namespace substitution', () => {
    expect(() => createInvocationRequestHash({ ...base, providerId: 'other' })).toThrow(/does not belong/);
  });

  it('rejects non-JSON values and unsafe object keys', () => {
    expect(() => createInvocationRequestHash({ ...base, input: { value: Number.NaN } })).toThrow(/non-finite/);
    expect(() => createInvocationRequestHash({ ...base, input: { value: undefined } })).toThrow(/unsupported/);
    const unsafe = JSON.parse('{"__proto__":{"polluted":true}}');
    expect(() => createInvocationRequestHash({ ...base, input: unsafe })).toThrow(/unsupported/);
  });

  it('rejects excessive nesting, collection sizes, and canonical payload size', () => {
    let nested: unknown = 'value';
    for (let i = 0; i < 14; i++) nested = { child: nested };
    expect(() => createInvocationRequestHash({ ...base, input: nested })).toThrow(/nesting/);
    expect(() => createInvocationRequestHash({ ...base, input: Array(101).fill('x') })).toThrow(/array items/);
    expect(() => createInvocationRequestHash({ ...base, input: { value: 'x'.repeat(13 * 1024) } })).toThrow(/maximum size/);
  });

  it('rejects invalid binding identifiers', () => {
    expect(() => createInvocationRequestHash({ ...base, creatorId: '' })).toThrow(/identifiers/);
    expect(() => createInvocationRequestHash({ ...base, connectionId: 'x'.repeat(129) })).toThrow(/identifiers/);
  });
});
