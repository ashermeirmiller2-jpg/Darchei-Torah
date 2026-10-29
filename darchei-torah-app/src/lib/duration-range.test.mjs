import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesDurationRange } from './duration-range.ts';

test('duration options use inclusive lower and exclusive upper bounds', () => {
  assert.equal(matchesDurationRange(0, 'any'), true);
  assert.equal(matchesDurationRange(null, 'any'), true);
  assert.equal(matchesDurationRange(899, 'under-15'), true);
  assert.equal(matchesDurationRange(900, 'under-15'), false);
  assert.equal(matchesDurationRange(900, '15-30'), true);
  assert.equal(matchesDurationRange(1799, '15-30'), true);
  assert.equal(matchesDurationRange(1800, '15-30'), false);
  assert.equal(matchesDurationRange(1800, '30-60'), true);
  assert.equal(matchesDurationRange(3600, '30-60'), false);
  assert.equal(matchesDurationRange(3600, '60-plus'), true);
  assert.equal(matchesDurationRange(undefined, '60-plus'), false);
});
