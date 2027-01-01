const { createDevicesHandlers } = require('@librechat/api');
const {
  createDevice,
  getDevice,
  listDevices,
  updateDevice,
  deleteDevice,
  revokeSessionsForDevice: revokeStoredSessionsForDevice,
} = require('~/models');

const handlers = createDevicesHandlers({
  createDevice,
  getDevice,
  listDevices,
  updateDevice,
  deleteDevice,
  revokeSessionsForDevice:
    typeof revokeStoredSessionsForDevice === 'function'
      ? (device, actor) => {
          let deviceKey = '';
          if (typeof device?.deviceId === 'string' && device.deviceId.trim()) {
            deviceKey = device.deviceId.trim();
          } else if (device?._id != null) {
            deviceKey = String(device._id);
          }
          if (!deviceKey || !actor?.userId) {
            return Promise.resolve({ deletedCount: 0 });
          }
          return revokeStoredSessionsForDevice(actor.userId, deviceKey);
        }
      : undefined,
});

module.exports = { handlers };
