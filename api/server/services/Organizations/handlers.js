const { createOrganizationHandlers } = require('@librechat/api');
const {
  createOrganization,
  getOrganization,
  listOrganizationsForUser,
  updateOrganization,
  deleteOrganization,
  getMembership,
  listOrganizationMemberships,
  addMembership,
  updateMembership,
  removeMembership,
  findUser,
  createNotification,
} = require('~/models');

const handlers = createOrganizationHandlers({
  createOrganization,
  getOrganization,
  listOrganizationsForUser,
  updateOrganization,
  deleteOrganization,
  getMembership,
  listOrganizationMemberships,
  addMembership,
  updateMembership,
  removeMembership,
  findUserByEmail: async (email) => {
    const user = await findUser({ email: String(email).toLowerCase() }, '_id name email');
    return user ? { id: String(user._id), name: user.name, email: user.email } : null;
  },
  notify: async ({ userId, organizationId, organizationName, role, kind }) => {
    if (typeof createNotification !== 'function') return;
    await createNotification({
      userId,
      type: 'system',
      title:
        kind === 'invited'
          ? `Invitation to join ${organizationName}`
          : `Invitation accepted for ${organizationName}`,
      body:
        kind === 'invited'
          ? `You were invited to join ${organizationName} as ${role}.`
          : `A member accepted the invitation to ${organizationName}.`,
      link: `/organizations/${organizationId}`,
      data: { kind: `organization_invite_${kind}`, organizationId, role },
    });
  },
});

module.exports = { handlers };
