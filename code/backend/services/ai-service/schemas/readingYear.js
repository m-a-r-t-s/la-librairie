// Structured output the LLM must return for My Reading Year (contracts, section 6).
// The chain checks it with this schema, and also checks that favoriteBook.workId is one of the
// books the user read that year (one retry with the problems, like the concierge's ranking).
// Our code adds year, stats, favoriteBook.title, mode and cached.
const { z } = require('zod');
const { WORK_ID } = require('./concierge');

const text = (max) => z.string().trim().min(1).max(max);

const readingYearSchema = z
  .object({
    headline: text(120),
    topSubjects: z.array(text(60)).max(5),
    favoriteBook: z
      .object({
        workId: z.string().regex(WORK_ID, 'workId must be an Open Library work ID such as OL27448W'),
        why: text(300),
      })
      .strict(),
    highlights: z.array(text(200)).min(1).max(4),
    suggestionForNextYear: text(300),
  })
  .strict();

module.exports = { readingYearSchema };
