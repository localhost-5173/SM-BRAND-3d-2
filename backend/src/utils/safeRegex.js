/**
 * SM BRAND — Safe user-supplied search text for MongoDB regular expressions (F-12).
 *
 * `?search=` values are compiled into `$regex` queries. MongoDB evaluates those patterns
 * with a backtracking engine, so text such as `(a+)+$` can pin a database worker. Escaping
 * every metacharacter turns the input into a literal substring match, which keeps normal
 * catalogue/lead searching working while making catastrophic backtracking impossible, and
 * the length cap bounds the work the database has to do per query.
 */

const MAX_SEARCH_LENGTH = 64;

function escapeRegex(value, maxLength = MAX_SEARCH_LENGTH) {
  return String(value == null ? '' : value)
    .trim()
    .slice(0, maxLength)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { escapeRegex, MAX_SEARCH_LENGTH };
