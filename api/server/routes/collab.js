const express = require('express');
const {
  cacheConfig,
  ioredisClient,
  registerShutdownTask,
  createCollabHandlers,
  createCollabStreamHub,
  createCollabRedisBridge,
  createIoRedisSubscriber,
  duplicateIoRedisClient,
  createWorkspaceAccessAssert,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { projectsLimiter } = require('~/server/middleware/limiters/projectsLimiter');
const db = require('~/models');

const router = express.Router();

function createCollabHub() {
  if (
    !cacheConfig.USE_REDIS ||
    ioredisClient == null ||
    typeof ioredisClient.duplicate !== 'function'
  ) {
    return createCollabStreamHub();
  }
  const prefix = cacheConfig.REDIS_KEY_PREFIX ? `${cacheConfig.REDIS_KEY_PREFIX}:` : '';
  const publisher = duplicateIoRedisClient(ioredisClient, { enableOfflineQueue: false });
  const subscriber = createIoRedisSubscriber(ioredisClient, '[CollabStream] subscriber');
  const bridge = createCollabRedisBridge({
    publisher,
    subscriber,
    channel: `${prefix}collab:stream`,
    disconnectOnClose: true,
  });
  return createCollabStreamHub({ bridge });
}

const hub = createCollabHub();
registerShutdownTask('collab stream hub', () => hub.close(), { priority: 80 });

const handlers = createCollabHandlers({
  createCollabRoom: db.createCollabRoom,
  getCollabRoomForUser: db.getCollabRoomForUser,
  listCollabRooms: db.listCollabRooms,
  addCollabMember: db.addCollabMember,
  removeCollabMember: db.removeCollabMember,
  createCollabComment: db.createCollabComment,
  listCollabComments: db.listCollabComments,
  getCollabComment: db.getCollabComment,
  resolveCollabComment: db.resolveCollabComment,
  deleteCollabComment: db.deleteCollabComment,
  updateCollabDraft: db.updateCollabDraft,
  upsertCollabPresence: db.upsertCollabPresence,
  listCollabPresence: db.listCollabPresence,
  deleteCollabPresence: db.deleteCollabPresence,
  appendCollabActivity: db.appendCollabActivity,
  listCollabActivity: db.listCollabActivity,
  hub,
  findUserByEmailOrUsername: async (query, tenantId) => {
    const user = await db.findUser({
      $or: [{ email: query.toLowerCase() }, { username: query }],
      ...(tenantId ? { tenantId } : {}),
    });
    if (!user) {
      return null;
    }
    return { id: String(user._id ?? user.id), name: user.name, email: user.email };
  },
  findUserById: async (userId, tenantId) => {
    if (!/^[a-f0-9]{24}$/i.test(String(userId))) {
      return null;
    }
    const user = await db.findUser({
      _id: String(userId),
      ...(tenantId ? { tenantId } : {}),
    });
    if (!user) {
      return null;
    }
    return { id: String(user._id ?? user.id), name: user.name, email: user.email };
  },
  updateCollabRoom: db.updateCollabRoom,
  deleteCollabRoom: db.deleteCollabRoom,
  assertProjectAccess: async (projectId, userId) => {
    const project = await db.getChatProject(userId, projectId);
    if (!project) {
      throw new Error('Project access denied');
    }
  },
  assertConversationAccess: async (conversationId, userId) => {
    const convo = await db.getConvo(userId, conversationId);
    if (!convo) {
      throw new Error('Conversation access denied');
    }
  },
  assertWorkspaceAccess: createWorkspaceAccessAssert({
    getWorkspace: db.getWorkspace,
    getOrganization: db.getOrganization,
    getMembership: db.getMembership,
  }),
});

router.use(requireJwtAuth);
router.use(projectsLimiter);

router.get('/rooms', handlers.listRooms);
router.post('/rooms', handlers.createRoom);
router.get('/rooms/:roomId/events', handlers.streamEvents);
router.get('/rooms/:roomId/comments', handlers.listComments);
router.post('/rooms/:roomId/comments', handlers.addComment);
router.post('/rooms/:roomId/comments/:commentId/resolve', handlers.resolveComment);
router.delete('/rooms/:roomId/comments/:commentId', handlers.deleteComment);
router.get('/rooms/:roomId/draft', handlers.getDraft);
router.put('/rooms/:roomId/draft', handlers.updateDraft);
router.get('/rooms/:roomId/activity', handlers.listActivity);
router.post('/rooms/:roomId/activity', handlers.postActivity);
router.put('/rooms/:roomId/presence', handlers.updatePresence);
router.post('/rooms/:roomId/presence', handlers.updatePresence);
router.delete('/rooms/:roomId/presence', handlers.leaveRoom);
router.post('/rooms/:roomId/members', handlers.inviteMember);
router.delete('/rooms/:roomId/members/:userId', handlers.removeMember);
router.get('/rooms/:roomId', handlers.getRoom);
router.patch('/rooms/:roomId', handlers.updateRoom);
router.delete('/rooms/:roomId', handlers.deleteRoom);

module.exports = router;
