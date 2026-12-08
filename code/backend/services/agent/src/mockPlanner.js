// The mock planner: stands in for the model when there is no LLM_API_KEY (or AI_MOCK=true).
//
// It answers like a model would (tool calls, then a final text) and goes through the same loop,
// allowlist, cap and logging, so the agent can be run and tested offline. It follows one fixed plan
// for the demo goal "find me a <subject> book I haven't read and add it to my <name> shelf":
//   1. list_my_shelves + get_reading_stats   (what shelves exist, what the user reads most)
//   2. get_shelf for each shelf              (which books the user already has)
//   3. search_books by subject               (the subject in the goal, else the user's top subject)
//   4. get_book_details on the first result that is not on a shelf yet
//   5. add_book_to_shelf, only if that tool is allowed in this run (the user still confirms it)
//   6. a final answer
// It decides from the tool results, so a shelf that does not exist or a failed call changes what it does.
// A real model (Groq) handles any goal; this planner only knows this one.

const SUBJECTS = [
  'science fiction', 'fantasy', 'mystery', 'romance', 'horror', 'thriller', 'history', 'biography',
  'poetry', 'classics', 'adventure', 'philosophy', 'young adult', 'humor', 'drama',
];

const parse = (text) => {
  try { return JSON.parse(text); } catch { return { error: text.slice(0, 200) }; }
};

const call = (name, args = {}) => ({
  id: `mock_${name}_${Math.random().toString(36).slice(2, 8)}`,
  type: 'function',
  function: { name, arguments: JSON.stringify(args) },
});

const final = (content) => ({ content, tool_calls: [] });

export function createMockLlm() {
  let phase = 'start';
  const results = {}; // tool name -> list of parsed results, in call order
  let picked = null;
  let target = null;
  const state = {}; // subject, why it was chosen, and the summary for the final answer

  return {
    name: 'mock planner',
    async chat({ messages, tools }) {
      // Read the results of the previous step (the tool messages after the last assistant message)
      const lastAssistant = messages.findLastIndex((m) => m.role === 'assistant');
      if (lastAssistant >= 0) {
        const names = Object.fromEntries(messages[lastAssistant].tool_calls.map((c) => [c.id, c.function.name]));
        for (const m of messages.slice(lastAssistant + 1)) {
          if (m.role === 'tool') (results[names[m.tool_call_id]] ??= []).push(parse(m.content));
        }
      }

      const goal = messages.find((m) => m.role === 'user').content;
      const has = (name) => tools.some((t) => t.function.name === name);
      const wantedShelf = goal.match(/(?:to|on|into) my (.+?) shelf/i)?.[1]?.trim() || 'To Read';

      switch (phase) {
        case 'start': {
          phase = 'shelves';
          const calls = [call('list_my_shelves')];
          if (has('get_reading_stats')) calls.push(call('get_reading_stats', {}));
          return { content: 'First I look at your shelves and what you read most this year.', tool_calls: calls };
        }

        case 'shelves': {
          const shelves = results.list_my_shelves?.[0]?.shelves;
          if (!Array.isArray(shelves)) return final(`I could not read your shelves: ${results.list_my_shelves?.[0]?.error ?? 'no answer'}`);
          target = shelves.find((s) => s.name.toLowerCase() === wantedShelf.toLowerCase())
            ?? shelves.find((s) => /to read|want/i.test(s.name) && /to read|want/i.test(wantedShelf));
          phase = 'search';
          return {
            content: 'Next I check which books are already on your shelves, so I do not suggest one you have.',
            tool_calls: shelves.slice(0, 4).map((s) => call('get_shelf', { shelfId: s.id })),
          };
        }

        case 'search': {
          const asked = SUBJECTS.find((s) => goal.toLowerCase().includes(s));
          const top = results.get_reading_stats?.[0]?.topSubjects?.[0]?.subject;
          state.subject = asked ?? top ?? 'fantasy';
          state.why = asked ? 'the subject you asked for' : top ? 'your top subject this year' : 'a popular subject';
          phase = 'details';
          return { content: `Now I search the catalog for ${state.subject}.`, tool_calls: [call('search_books', { subject: state.subject, limit: 10 })] };
        }

        case 'details': {
          const owned = new Set((results.get_shelf ?? []).flatMap((s) => (s.entries ?? []).map((e) => e.workId)));
          const found = results.search_books?.[0]?.results;
          if (!Array.isArray(found)) return final(`The catalog search failed: ${results.search_books?.[0]?.error ?? 'no answer'}`);
          picked = found.find((b) => b.workId && !owned.has(b.workId));
          if (!picked) return final(`Every ${state.subject} book the search returned is already on your shelves, so I did not pick one.`);
          state.ownedCount = owned.size;
          phase = 'add';
          return { content: `"${picked.title}" is not on your shelves yet. Let me read its details.`, tool_calls: [call('get_book_details', { workId: picked.workId })] };
        }

        case 'add': {
          const details = results.get_book_details?.[0];
          if (details && !details.error) picked = { ...picked, ...details };
          const book = `"${picked.title}" by ${(picked.authors ?? []).join(', ') || 'an unknown author'}` +
            `${picked.firstPublishYear ? ` (${picked.firstPublishYear})` : ''}, workId ${picked.workId}`;
          const why = `It matches ${state.subject} (${state.why}) and is not on any of your shelves (you have ${state.ownedCount} books shelved).`;
          if (!target) return final(`I picked ${book}. ${why} I did not add it: you have no shelf named "${wantedShelf}".`);
          if (!has('add_book_to_shelf')) {
            return final(`I picked ${book}. ${why} I did not add it to "${target.name}": this run is read-only (start the agent with --allow-writes to let it add books).`);
          }
          phase = 'done';
          state.summary = { book, why };
          return { content: `Adding ${book} to your "${target.name}" shelf.`, tool_calls: [call('add_book_to_shelf', { shelfId: target.id, workId: picked.workId, status: 'wantToRead' })] };
        }

        default: {
          const added = results.add_book_to_shelf?.[0];
          if (/said no/.test(added?.error ?? '')) {
            return final(`I picked ${state.summary.book}. ${state.summary.why} You said no, so I did not add it to "${target.name}".`);
          }
          if (added?.error) return final(`I picked ${state.summary.book}, but adding it to "${target.name}" failed: ${added.error}`);
          return final(`Added ${state.summary.book} to your "${target.name}" shelf as want to read. ${state.summary.why}`);
        }
      }
    },
  };
}
