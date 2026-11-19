// Structured output the LLM must return when it ranks the verified candidates (Weekly Report 2, C.2).
// Everything else in the concierge response (book details, toolsUsed, mode) is added by our code.
const { z } = require('zod');

const WORK_ID = /^OL\d+W$/;

const rankingSchema = z
  .object({
    followUpQuestion: z.string().trim().min(1).max(300).nullable(),
    picks: z
      .array(
        z
          .object({
            workId: z.string().regex(WORK_ID, 'workId must be an Open Library work ID such as OL27448W'),
            explanation: z.string().trim().min(1).max(300),
          })
          .strict()
      )
      .max(5),
  })
  .strict();

// Turn a Zod error into short, readable problems (sent back to the LLM on the retry)
const describeIssues = (error) =>
  error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);

module.exports = { rankingSchema, describeIssues, WORK_ID };
