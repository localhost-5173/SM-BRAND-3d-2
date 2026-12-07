const test = require('node:test');
const assert = require('node:assert');

const { escapeRegex, MAX_SEARCH_LENGTH } = require('../src/utils/safeRegex');

test('F-12: regex metacharacters are escaped', () => {
  const input = '.*+?^${}()|[]\\';
  const escaped = escapeRegex(input);

  assert.notStrictEqual(escaped, input);
  assert.strictEqual(new RegExp(escaped, 'i').test(input), true);
});

test('F-12: a catastrophic-backtracking pattern becomes a literal substring', () => {
  const input = '(a+)+$';
  const escaped = escapeRegex(input);
  const pattern = new RegExp(escaped, 'i');

  assert.strictEqual(pattern.test('(a+)+$'), true);
  assert.strictEqual(pattern.test('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), false);
});

test('F-12: plain search text is unchanged and still matches case-insensitively', () => {
  const escaped = escapeRegex('Strap');

  assert.strictEqual(escaped, 'Strap');
  assert.strictEqual(new RegExp(escaped, 'i').test('strapping machine'), true);
});

test('F-12: input is trimmed and capped at MAX_SEARCH_LENGTH', () => {
  const escaped = escapeRegex(`   ${'a'.repeat(200)}   `);

  assert.strictEqual(escaped.length, MAX_SEARCH_LENGTH);
  assert.strictEqual(escaped, 'a'.repeat(MAX_SEARCH_LENGTH));
});

test('F-12: null and undefined inputs become an empty pattern', () => {
  assert.strictEqual(escapeRegex(null), '');
  assert.strictEqual(escapeRegex(undefined), '');
});
