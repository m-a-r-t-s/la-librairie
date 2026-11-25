// Open Library work ID validation (e.g. OL27448W), used by the shelf endpoints.
// The Catalog service has the same check for its own endpoints.
const { ApiError } = require('./errors');

const WORK_ID_PATTERN = /^OL\d+W$/;

function validateWorkId(workId) {
  if (!WORK_ID_PATTERN.test(workId)) {
    throw new ApiError(400, 'workId must be an Open Library work ID, e.g. OL27448W');
  }
}

module.exports = { validateWorkId, WORK_ID_PATTERN };
