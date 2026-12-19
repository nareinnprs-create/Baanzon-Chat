const { createFeedbackHandlers } = require('@librechat/api');
const {
  createFeedback,
  getFeedback,
  listFeedback,
  updateFeedback,
  deleteFeedback,
  deleteMessages,
} = require('~/models');

const handlers = createFeedbackHandlers({
  createFeedback,
  getFeedback,
  listFeedback,
  updateFeedback,
  deleteFeedback,
  deleteMessages,
});

module.exports = { handlers };
