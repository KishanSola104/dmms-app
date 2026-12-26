const mongoose = require('mongoose');

let cachedSupportsTransactions = null;

async function supportsTransactions() {
  if (cachedSupportsTransactions !== null) return cachedSupportsTransactions;
  try {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      return false;
    }
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    cachedSupportsTransactions = Boolean(hello && (hello.setName || hello.msg === 'isdbgrid'));
    return cachedSupportsTransactions;
  } catch {
    return false;
  }
}

/**
 * Run a database operation inside a MongoDB transaction when connected to a replica set / sharded cluster,
 * or execute with a compensating rollback function on standalone MongoDB.
 */
async function runWithTransactionFallback(workFn, rollbackFn = null) {
  const useTxn = await supportsTransactions();

  if (useTxn) {
    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        result = await workFn(session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  try {
    return await workFn(null);
  } catch (err) {
    if (typeof rollbackFn === 'function') {
      try {
        await rollbackFn();
      } catch (rollbackErr) {
        console.error('[TransactionFallback] Rollback error:', rollbackErr.message);
      }
    }
    throw err;
  }
}

function resetTransactionCache() {
  cachedSupportsTransactions = null;
}

module.exports = {
  supportsTransactions,
  runWithTransactionFallback,
  resetTransactionCache
};
