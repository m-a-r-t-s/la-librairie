// Moderation log: every admin rename or delete of a shelf, stored in MongoDB Atlas
// (a managed database hosted on Google Cloud), collection "moderation_log".
//
// Optional by design: with no MONGODB_URI (e.g. a clean clone), actions are only printed to
// the console, and everything else works as before. Saving never blocks or breaks moderation:
// if Atlas is slow or down, the action still happens and the log entry is skipped with a warning.
const { MongoClient } = require('mongodb');

const URI = (process.env.MONGODB_URI || '').trim();
const DB_NAME = process.env.MONGODB_DB || 'librairie';
const COLLECTION = 'moderation_log';
const TIMEOUT_MS = 3000;

let collectionPromise = null;

const isConfigured = () => URI !== '';

// Connect once, on first use; after a failure, the next call tries again
function getCollection() {
  if (!collectionPromise) {
    const client = new MongoClient(URI, { serverSelectionTimeoutMS: TIMEOUT_MS, appName: 'la-librairie-monolith' });
    collectionPromise = client.connect()
      .then((c) => c.db(DB_NAME).collection(COLLECTION))
      .catch((err) => { collectionPromise = null; throw err; });
  }
  return collectionPromise;
}

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer from Atlas within ${TIMEOUT_MS} ms`)), TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const describe = (e) => (e.action === 'RENAME'
  ? `${e.admin} renamed shelf ${e.shelfId} (owner: ${e.owner}) to "${e.newName}"`
  : `${e.admin} deleted shelf ${e.shelfId} "${e.shelfName}" (owner: ${e.owner})`);

/** Records one moderation action. Never throws. Returns true if it was saved to Atlas. */
async function record(entry) {
  const doc = { ...entry, at: new Date() };
  console.info(`[moderation] ${describe(doc)}`);
  if (!isConfigured()) return false;
  try {
    await withTimeout(getCollection().then((col) => col.insertOne(doc)));
    return true;
  } catch (err) {
    console.warn(`[moderation] could not save to the moderation log: ${err.message}`);
    return false;
  }
}

/** The newest entries first. Throws if Atlas is configured but cannot be reached. */
async function list(limit) {
  if (!isConfigured()) return null;
  const docs = await withTimeout(getCollection().then((col) =>
    col.find({}, { projection: { _id: 0 } }).sort({ at: -1 }).limit(limit).toArray()));
  return docs.map((d) => ({ ...d, at: d.at instanceof Date ? d.at.toISOString() : d.at }));
}

module.exports = { record, list, isConfigured };
