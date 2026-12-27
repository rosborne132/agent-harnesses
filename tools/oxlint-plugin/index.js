// Local Oxlint JS plugin. Rule: local/max-file-tokens
// Fails a file whose estimated token count (characters / 4) exceeds `max` (default 5000).

export const CHARS_PER_TOKEN = 4;
export const DEFAULT_MAX_TOKENS = 5000;

export const estimateTokens = (text) => Math.ceil(text.length / CHARS_PER_TOKEN);

export const maxFileTokens = {
  meta: {
    type: "suggestion",
    docs: { description: "Disallow files over an estimated token count (characters / 4)." },
    schema: [
      {
        type: "object",
        properties: { max: { type: "integer", minimum: 1 } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const max = context.options[0]?.max ?? DEFAULT_MAX_TOKENS;
    return {
      Program(node) {
        const tokens = estimateTokens(context.sourceCode.text);
        if (tokens > max) {
          context.report({
            node,
            message: `File is ~${tokens} tokens (chars / ${CHARS_PER_TOKEN}), over the ${max} limit. Split it into smaller files.`,
          });
        }
      },
    };
  },
};

export default {
  meta: { name: "local" },
  rules: { "max-file-tokens": maxFileTokens },
};
