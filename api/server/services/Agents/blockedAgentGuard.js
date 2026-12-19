const mongoose = require('mongoose');
const { createBlockedAgentGuard } = require('@librechat/api');

module.exports = createBlockedAgentGuard({
  isBlocked: async ({ userId, agentId }) => {
    const collection = mongoose.connection?.db?.collection('agent_blocks');
    if (!collection) {
      return false;
    }
    const row = await collection.findOne({ userId, agentId }, { projection: { _id: 1 } });
    return row != null;
  },
});
