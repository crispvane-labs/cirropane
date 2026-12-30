/**
 * Boolean & Search Operators Engine for CirroPane Search Help.
 * Supports:
 * - Core Boolean: AND, OR, NOT / AND NOT, shorthand -term exclusion
 * - Nesting / Grouping: (...)
 * - Exact Phrase: "..."
 * - Truncation & Wildcards: * (0+ word chars), ? and # (single word char)
 * - Proximity: NEAR/n and W/n (within n words)
 * - Field / Scope Qualifier: section:<slug>
 */

const MAX_QUERY_LENGTH = 256;

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wildcardToRegexPattern(term) {
  let out = "";
  for (const ch of term) {
    if (ch === "*") {
      out += "[a-z0-9_-]*";
    } else if (ch === "?" || ch === "#") {
      out += "[a-z0-9_-]";
    } else {
      out += escapeRegex(ch);
    }
  }
  return out;
}

function tokenizeQuery(rawQuery) {
  const input = String(rawQuery || "").slice(0, MAX_QUERY_LENGTH).trim();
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
      const phrase = input.slice(i + 1, end).trim().toLowerCase();
      if (phrase) {
        tokens.push({ type: "PHRASE", value: phrase });
      }
      i = end < input.length ? end + 1 : input.length;
      continue;
    }

    // Read word/operator token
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
    } else if (rawWord.startsWith("-") && rawWord.length > 1) {
      tokens.push({ type: "NOT" });
      tokens.push({ type: "TERM", value: rawWord.slice(1).toLowerCase() });
    } else if (/^section:[a-z0-9-]+$/i.test(rawWord)) {
      tokens.push({ type: "FIELD_SECTION", value: rawWord.slice(8).toLowerCase() });
    } else {
      tokens.push({ type: "TERM", value: rawWord.toLowerCase() });
    }

    i = end;
  }

  return tokens;
}

function matchTermInText(term, normalizedText) {
  if (!term) return true;
  if (term.includes("*") || term.includes("?") || term.includes("#")) {
    const pattern = `\\b${wildcardToRegexPattern(term)}\\b`;
    try {
      return new RegExp(pattern, "i").test(normalizedText);
    } catch {
      return normalizedText.includes(term.replace(/[*?#]/g, ""));
    }
  }
  return normalizedText.includes(term);
}

function matchProximity(leftTerm, rightTerm, maxDistance, words) {
  if (!leftTerm || !rightTerm || !words.length) return false;
  const leftRe = new RegExp(`^${wildcardToRegexPattern(leftTerm)}$`, "i");
  const rightRe = new RegExp(`^${wildcardToRegexPattern(rightTerm)}$`, "i");

  const leftPositions = [];
  const rightPositions = [];

  for (let idx = 0; idx < words.length; idx += 1) {
    if (leftRe.test(words[idx])) leftPositions.push(idx);
    if (rightRe.test(words[idx])) rightPositions.push(idx);
  }

  for (const lp of leftPositions) {
    for (const rp of rightPositions) {
      if (Math.abs(lp - rp) <= maxDistance + 1) {
        return true;
      }
    }
  }
  return false;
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

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++] || null;

  function parseOr() {
    let left = parseAnd();
    while (peek()?.type === "OR") {
      consume();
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
      const operand = parseNot();
      return (ctx) => !operand(ctx);
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) {
      return () => true;
    }

    if (tok.type === "LPAREN") {
      consume();
      const inner = parseOr();
      if (peek()?.type === "RPAREN") {
        consume();
      }
      return inner;
    }

    if (tok.type === "PHRASE") {
      consume();
      const phrase = tok.value;
      return (ctx) => ctx.normalizedText.includes(phrase);
    }

    if (tok.type === "FIELD_SECTION") {
      consume();
      const slug = tok.value;
      return (ctx) => ctx.sectionId.includes(slug) || ctx.titleLower.includes(slug);
    }

    if (tok.type === "TERM") {
      consume();
      const leftVal = tok.value;
      if (peek()?.type === "NEAR") {
        const nearTok = consume();
        const rightTok = peek();
        if (rightTok && rightTok.type === "TERM") {
          consume();
          const rightVal = rightTok.value;
          const dist = nearTok.distance;
          return (ctx) => matchProximity(leftVal, rightVal, dist, ctx.words);
        }
      }
      return (ctx) => matchTermInText(leftVal, ctx.normalizedText);
    }

    // Skip stray unmatched token cleanly
    consume();
    return () => true;
  }

  const evaluator = parseOr();

  return (doc) => {
    const combined = `${doc.title}\n${doc.body}`.toLowerCase();
    const words = combined.match(/[a-z0-9_-]+/g) || [];
    return evaluator({
      sectionId: doc.id.toLowerCase(),
      titleLower: doc.title.toLowerCase(),
      normalizedText: combined,
      words,
    });
  };
}
