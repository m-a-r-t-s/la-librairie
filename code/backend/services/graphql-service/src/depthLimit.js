//
// depthLimit.js - rejects queries nested deeper than MAX_DEPTH, before they run
//
// The schema has a cycle (Shelf -> entries -> ShelfEntry -> shelf -> entries -> ...),
// so without a limit one small query could make the service call the monolith
// thousands of times. Introspection fields (__schema, __type) are not counted, so
// GraphiQL keeps working.
//
import { GraphQLError, Kind } from 'graphql';

function depthOf(selectionSet, fragments, visited) {
  if (!selectionSet) return 0;
  let max = 0;
  for (const selection of selectionSet.selections) {
    let depth = 0;
    if (selection.kind === Kind.FIELD) {
      if (selection.name.value.startsWith('__')) continue;
      depth = selection.selectionSet ? 1 + depthOf(selection.selectionSet, fragments, visited) : 0;
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      depth = depthOf(selection.selectionSet, fragments, visited);
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const name = selection.name.value;
      if (visited.has(name) || !fragments[name]) continue;   // cycles are reported by GraphQL itself
      depth = depthOf(fragments[name].selectionSet, fragments, new Set([...visited, name]));
    }
    max = Math.max(max, depth);
  }
  return max;
}

/** A GraphQL validation rule: query depth (levels of nested objects) must be <= max. */
export function depthLimit(max) {
  return (context) => {
    const fragments = Object.fromEntries(
      context.getDocument().definitions
        .filter((def) => def.kind === Kind.FRAGMENT_DEFINITION)
        .map((def) => [def.name.value, def])
    );
    return {
      OperationDefinition(node) {
        const depth = depthOf(node.selectionSet, fragments, new Set());
        if (depth > max) {
          context.reportError(new GraphQLError(`Query is too deep: ${depth} levels (maximum ${max})`, {
            nodes: [node],
            extensions: { code: 'DEPTH_LIMIT_EXCEEDED' },
          }));
        }
      },
    };
  };
}
