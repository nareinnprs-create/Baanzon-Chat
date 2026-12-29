const { logger } = require('@librechat/data-schemas');
const { findUser, listDevices, createDevice, updateDevice } = require('~/models');
const sendEmail = require('~/server/utils/sendEmail');

function clientIp(req) {
  const forwarded = req?.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const first = typeof raw === 'string' ? raw.split(',')[0].trim() : '';
  return (first || req?.ip || req?.socket?.remoteAddress || '').toString().slice(0, 64);
}

/** Lightweight UA description for the alert email; not used for authorization. */
function describeClient(userAgent) {
  const ua = typeof userAgent === 'string' ? userAgent : '';
  let browser = 'Unknown browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  let os = 'Unknown OS';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return { browser, os, deviceName: `${browser} on ${os}` };
}

/**
 * Records a successful sign-in's device and emails the account owner when the
 * device is not already in their active device registry and login alerts are on.
 * Best-effort: failures are logged and never block or fail the login itself.
 */
async function notifyNewLogin({ userId, req } = {}) {
  if (!userId) {
    return { newDevice: false, alerted: false };
  }
  try {
    const user = await findUser({ _id: userId }, 'email name loginAlerts tenantId');
    if (!user) {
      return { newDevice: false, alerted: false };
    }
    const userAgent = String(req?.headers?.['user-agent'] || '')
      .trim()
      .slice(0, 1000);
    const ipAddress = clientIp(req);
    const devices = await listDevices({ userId: String(userId), isActive: true });
    const known = devices.find((device) =>
      userAgent
        ? device.userAgent === userAgent
        : Boolean(ipAddress) && device.ipAddress === ipAddress,
    );
    if (known) {
      if (known._id) {
        await updateDevice(String(known._id), {
          lastSeenAt: new Date(),
          ...(ipAddress ? { ipAddress } : {}),
        }).catch(() => undefined);
      }
      return { newDevice: false, alerted: false };
    }

    const { browser, os, deviceName } = describeClient(userAgent);
    try {
      await createDevice({
        userId: String(userId),
        deviceName,
        platform: 'web',
        os,
        browser,
        ...(ipAddress ? { ipAddress } : {}),
        ...(userAgent ? { userAgent } : {}),
        lastSeenAt: new Date(),
        isActive: true,
        ...(user.tenantId ? { tenantId: user.tenantId } : {}),
      });
    } catch (error) {
      logger.warn('[loginAlerts] Failed to record new device:', error?.message);
    }

    if (user.loginAlerts === false || !user.email) {
      return { newDevice: true, alerted: false };
    }

    const appTitle = process.env.APP_TITLE || 'Baanzon Chat';
    const baseUrl = (process.env.DOMAIN_CLIENT || 'https://chat.opraiz.com').replace(/\/$/, '');
    try {
      await sendEmail({
        email: user.email,
        subject: `New sign-in to your ${appTitle} account`,
        template: 'loginAlert.hbs',
        payload: {
          name: user.name || 'there',
          appTitle,
          deviceName,
          ipAddress: ipAddress || 'Unknown',
          time: new Date().toUTCString(),
          securityUrl: `${baseUrl}/settings/account`,
        },
      });
      return { newDevice: true, alerted: true };
    } catch (error) {
      logger.error('[loginAlerts] Failed to send login alert email:', error?.message);
      return { newDevice: true, alerted: false };
    }
  } catch (error) {
    logger.error('[loginAlerts] Failed to process login alert:', error?.message);
    return { newDevice: false, alerted: false };
  }
}

module.exports = { notifyNewLogin, describeClient };
