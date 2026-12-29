import { describe, it, expect } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { sha256Hex, surveyIdFor } from '../survey-id';

describe('sha256Hex', () => {
  it('matches known vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('matches node:crypto across block boundaries and non-ASCII input', () => {
    for (const length of [1, 55, 56, 63, 64, 65, 119, 120, 200]) {
      const input = randomBytes(length).toString('base64').slice(0, length) + 'é✓';
      expect(sha256Hex(input)).toBe(createHash('sha256').update(input, 'utf8').digest('hex'));
    }
  });
});

describe('surveyIdFor', () => {
  // Must agree with the rules: sid == sha256(uid + '/' + sidNonce)[0:32].
  it('binds the survey id to its creator', () => {
    const expected = createHash('sha256').update('uid-1/nonce-1').digest('hex').slice(0, 32);
    expect(surveyIdFor('uid-1', 'nonce-1')).toBe(expected);
  });
});
