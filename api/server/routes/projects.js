const express = require('express');
const { createProjectHandlers, createWorkspaceAccessAssert } = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { projectsLimiter } = require('~/server/middleware/limiters/projectsLimiter');
const db = require('~/models');

const router = express.Router();
const handlers = createProjectHandlers({
  listChatProjects: db.listChatProjects,
  createChatProject: db.createChatProject,
  getChatProject: db.getChatProject,
  updateChatProject: db.updateChatProject,
  deleteChatProject: db.deleteChatProject,
  assignConversationToProject: db.assignConversationToProject,
  addProjectDecision: db.addProjectDecision,
  removeProjectDecision: db.removeProjectDecision,
  addChatProjectMember: db.addChatProjectMember,
  removeChatProjectMember: db.removeChatProjectMember,
  findUserByEmailOrUsername: async (query) => {
    const user = await db.findUser({
      $or: [{ email: query.toLowerCase() }, { username: query }],
    });
    if (!user) {
      return null;
    }
    return { id: String(user._id ?? user.id), name: user.name, email: user.email };
  },
  findUserById: async (userId) => {
    if (!/^[a-f0-9]{24}$/i.test(String(userId))) {
      return null;
    }
    const user = await db.getUserById(String(userId));
    if (!user) {
      return null;
    }
    return { id: String(user._id ?? user.id), name: user.name, email: user.email };
  },
  assertWorkspaceAccess: createWorkspaceAccessAssert({
    getWorkspace: db.getWorkspace,
    getOrganization: db.getOrganization,
    getMembership: db.getMembership,
  }),
});

router.use(requireJwtAuth);
router.use(projectsLimiter);

router.get('/', handlers.listProjects);
router.post('/', handlers.createProject);
router.put('/conversations/:conversationId', handlers.assignConversationToProject);
router.get('/:projectId', handlers.getProject);
router.patch('/:projectId', handlers.updateProject);
router.get('/:projectId/members', handlers.listMembers);
router.post('/:projectId/members', handlers.addMember);
router.delete('/:projectId/members/:userId', handlers.removeMember);
router.post('/:projectId/decisions', handlers.addDecision);
router.delete('/:projectId/decisions/:decisionId', handlers.removeDecision);
router.delete('/:projectId', handlers.deleteProject);

module.exports = router;
