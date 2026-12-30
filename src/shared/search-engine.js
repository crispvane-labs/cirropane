/**
 * Boolean & Search Operators Engine for CirroPane Search Help.
 * Supports:
 * - Core Boolean: AND, OR, NOT / AND NOT, shorthand -term / -(...) / -"..." / -section:
 * - Nesting / Grouping: (...)
 * - Exact Phrase: "..." (including curly quotes)
 * - Truncation & Wildcards: * (0+ word chars), ? and # (single word char) via linear O(W*P) matcher
 * - Proximity: NEAR/n and W/n (terms or phrases within n words)
 * - Field / Scope Qualifier: section:<slug>
 * Malformed or operator-only queries safely return no matches without throwing.
 */

const MAX_QUERY_LENGTH = 256;

/**
 * Linear-time wildcard matcher (zero ReDoS backtracking risk).
 */
function wildcardMatch(pattern, word) {
  let p = 0;
  let w = 0;
  let starAt = -1;
  let resumeAt = 0;
  while (w < word.length) {
    const ch = pattern[p];
    if (ch === "*") {
      starAt = p;
      resumeAt = w;
      p += 1;
    } else if (ch !== undefined && (ch === word[w] || ch === "?" || ch === "#")) {
      p += 1;
      w += 1;
    } else if (starAt >= 0) {
      resumeAt += 1;
      w = resumeAt;
      p = starAt + 1;
    } else {
      return false;
    }
  }
  while (pattern[p] === "*") p += 1;
  return p === pattern.length;
}

function splitWords(text, keepWildcards = false) {
  return text.match(keepWildcards ? /[a-z0-9_*?#-]+/g : /[a-z0-9_-]+/g) || [];
}

/** Allow hyphenated terms like "open-meteo" to match "open-meteo", "open", and "meteo". */
function expandHyphenated(words) {
  const out = new Set(words);
  for (const word of words) {
    const parts = word.split("-").filter(Boolean).slice(0, 8);
    for (let from = 0; from < parts.length; from += 1) {
      for (let to = from + 1; to <= parts.length; to += 1) {
        out.add(parts.slice(from, to).join("-"));
      }
    }
  }
  return [...out];
}

function tokenizeQuery(rawQuery) {
  const input = String(rawQuery || "")
    .slice(0, MAX_QUERY_LENGTH)
    .replace(/[\u201C\u201D]/g, '"')
    .trim();
  const tokens = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === "(") {
      tokens.push({ type: "LPAREN" });
      i += 1;
      continue;
    }

    if (ch === ")") {
      tokens.push({ type: "RPAREN" });
      i += 1;
      continue;
    }

    if (ch === '"') {
      let end = i + 1;
      while (end < input.length && input[end] !== '"') {
        end += 1;
      }
      if (end >= input.length) {
        tokens.push({ type: "INVALID" });
        break;
      }
      const phrase = input.slice(i + 1, end).trim().toLowerCase().replace(/\s+/g, " ");
      if (!phrase) {
        tokens.push({ type: "INVALID" });
      } else {
        tokens.push({ type: "PHRASE", value: phrase });
      }
      i = end + 1;
      continue;
    }

    if (ch === "-" && i + 1 < input.length && !/[\s)]/.test(input[i + 1])) {
      tokens.push({ type: "NOT" });
      i += 1;
      continue;
    }

    let end = i;
    while (end < input.length && !/[\s()"]/.test(input[end])) {
      end += 1;
    }
    const rawWord = input.slice(i, end);
    const upper = rawWord.toUpperCase();

    if (upper === "AND") {
      tokens.push({ type: "AND" });
    } else if (upper === "OR") {
      tokens.push({ type: "OR" });
    } else if (upper === "NOT") {
      tokens.push({ type: "NOT" });
    } else if (/^(NEAR|W)\/\d+$/i.test(rawWord)) {
      const distance = Math.max(0, Math.min(50, Number(rawWord.split("/")[1]) || 0));
      tokens.push({ type: "NEAR", distance });
    } else if (/^section:[a-z0-9-]+$/i.test(rawWord)) {
      tokens.push({ type: "FIELD_SECTION", value: rawWord.slice(8).toLowerCase() });
    } else {
      tokens.push({ type: "TERM", value: rawWord.toLowerCase() });
    }

    i = end;
  }

  return tokens;
}

function findSequence(patterns, words) {
  const hits = [];
  for (let start = 0; start + patterns.length <= words.length; start += 1) {
    if (patterns.every((pattern, offset) => wildcardMatch(pattern, words[start + offset]))) {
      hits.push({ start, end: start + patterns.length - 1 });
    }
  }
  return hits;
}

function matchTermInText(term, ctx) {
  if (!/[*?#]/.test(term)) return ctx.normalizedText.includes(term);
  const patterns = splitWords(term, true);
  if (patterns.length === 1) {
    return ctx.searchableWords.some((word) => wildcardMatch(patterns[0], word));
  }
  return findSequence(patterns, ctx.words).length > 0;
}

function matchProximity(left, right, maxDistance, words) {
  const leftPatterns = splitWords(left, true);
  const rightPatterns = splitWords(right, true);
  if (!leftPatterns.length || !rightPatterns.length) return false;
  const rightHits = findSequence(rightPatterns, words);
  return findSequence(leftPatterns, words).some((l) =>
    rightHits.some((r) => Math.max(r.start - l.end, l.start - r.end) - 1 <= maxDistance)
  );
}

/**
 * Compile a query string into an AST evaluator function for Help items.
 * @param {string} rawQuery
 * @returns {(doc: { id: string, title: string, body: string }) => boolean}
 */
export function compileSearchMatcher(rawQuery) {
  const tokens = tokenizeQuery(rawQuery);
  if (tokens.length === 0) {
    return () => true;
  }

  let invalid = tokens.some((tok) => tok.type === "INVALID");
  const hasOperand = tokens.some(
    (tok) => tok.type === "TERM" || tok.type === "PHRASE" || tok.type === "FIELD_SECTION"
  );
  if (!hasOperand) {
    return () => false;
  }

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++] || null;

  function parseOr() {
    let left = parseAnd();
    while (peek()?.type === "OR") {
      consume();
      if (!peek() || peek().type === "OR" || peek().type === "RPAREN") {
        invalid = true;
        return () => false;
      }
      const right = parseAnd();
      const prevLeft = left;
      left = (ctx) => prevLeft(ctx) || right(ctx);
    }
    return left;
  }

  function parseAnd() {
    let left = parseNot();
    while (peek() && peek().type !== "OR" && peek().type !== "RPAREN") {
      if (peek().type === "AND") {
        consume();
        if (!peek() || peek().type === "AND" || peek().type === "OR" || peek().type === "RPAREN") {
          invalid = true;
          return () => false;
        }
      }
      const right = parseNot();
      const prevLeft = left;
      left = (ctx) => prevLeft(ctx) && right(ctx);
    }
    return left;
  }

  function parseNot() {
    if (peek()?.type === "NOT") {
      consume();
      if (!peek() || peek().type === "OR" || peek().type === "AND" || peek().type === "RPAREN") {
        invalid = true;
        return () => false;
      }
      const operand = parseNot();
      return (ctx) => !operand(ctx);
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) {
      invalid = true;
      return () => false;
    }

    if (tok.type === "LPAREN") {
      consume();
      if (!peek() || peek().type === "RPAREN") {
        invalid = true;
        return () => false;
      }
      const inner = parseOr();
      if (peek()?.type === "RPAREN") {
        consume();
      } else {
        invalid = true;
      }
      return inner;
    }

    if (tok.type === "FIELD_SECTION") {
      consume();
      const slug = tok.value;
      return (ctx) => ctx.sectionId.includes(slug) || ctx.titleLower.includes(slug);
    }

    if (tok.type === "TERM" || tok.type === "PHRASE") {
      consume();
      if (peek()?.type === "NEAR") {
        const { distance } = consume();
        const rightTok = peek();
        if (rightTok && (rightTok.type === "TERM" || rightTok.type === "PHRASE")) {
          consume();
          const leftVal = tok.value;
          const rightVal = rightTok.value;
          return (ctx) => matchProximity(leftVal, rightVal, distance, ctx.words);
        }
        invalid = true;
        return () => false;
      }
      return tok.type === "PHRASE"
        ? (ctx) => ctx.normalizedText.includes(tok.value)
        : (ctx) => matchTermInText(tok.value, ctx);
    }

    invalid = true;
    consume();
    return () => false;
  }

  const evaluator = parseOr();
  if (pos !== tokens.length || invalid) {
    return () => false;
  }

  return (doc) => {
    const combined = `${doc.title}\n${doc.body}`.toLowerCase().replace(/\s+/g, " ");
    const words = splitWords(combined);
    return evaluator({
      sectionId: doc.id.toLowerCase(),
      titleLower: doc.title.toLowerCase(),
      normalizedText: combined,
      words,
      searchableWords: expandHyphenated(words),
    });
  };
}
