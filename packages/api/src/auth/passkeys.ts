import type { Request, Response } from 'express';

/**
 * WebAuthn / passkey verification requires a maintained CBOR + attestation
 * library. No such dependency is installed in this deployment and adding one
 * requires a lockfile change, so every mutating endpoint fails closed with 501
 * and the UI renders an honest unavailable state. No endpoint here ever reports
 * success, stores a credential, or issues a session.
 */
export const PASSKEYS_REQUIRED_DEPENDENCY = '@simplewebauthn/server';
export const PASSKEYS_BROWSER_DEPENDENCY = '@simplewebauthn/browser';

export const PASSKEYS_UNAVAILABLE_BODY = {
  error: 'Passkeys are not available on this server',
  code: 'PASSKEYS_UNAVAILABLE',
  requiredDependency: PASSKEYS_REQUIRED_DEPENDENCY,
  browserDependency: PASSKEYS_BROWSER_DEPENDENCY,
} as const;

export interface PasskeyStatus {
  available: false;
  enabled: false;
  reason: 'webauthn_dependency_missing';
  requiredDependency: typeof PASSKEYS_REQUIRED_DEPENDENCY;
  browserDependency: typeof PASSKEYS_BROWSER_DEPENDENCY;
}

export function getPasskeyStatus(): PasskeyStatus {
  return {
    available: false,
    enabled: false,
    reason: 'webauthn_dependency_missing',
    requiredDependency: PASSKEYS_REQUIRED_DEPENDENCY,
    browserDependency: PASSKEYS_BROWSER_DEPENDENCY,
  };
}

export interface PasskeyHandlers {
  getStatus: (req: Request, res: Response) => Response;
  registerOptions: (req: Request, res: Response) => Response;
  registerVerify: (req: Request, res: Response) => Response;
  loginOptions: (req: Request, res: Response) => Response;
  loginVerify: (req: Request, res: Response) => Response;
}

export function createPasskeyHandlers(): PasskeyHandlers {
  const unavailable = (_req: Request, res: Response): Response =>
    res.status(501).json(PASSKEYS_UNAVAILABLE_BODY);
  return {
    getStatus: (_req, res) => res.status(200).json(getPasskeyStatus()),
    registerOptions: unavailable,
    registerVerify: unavailable,
    loginOptions: unavailable,
    loginVerify: unavailable,
  };
}
