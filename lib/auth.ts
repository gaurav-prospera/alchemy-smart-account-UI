/**
 * Session JWT for API identification.
 * Backend derives wallet (or user id) from the token instead of accepting wallet in query/body.
 */

import * as jose from "jose";

const JWT_SECRET_ENV = "JWT_SECRET";
const DEFAULT_EXPIRY_HOURS = 24;

function getSecret(): Uint8Array {
  const secret = process.env[JWT_SECRET_ENV];
  if (!secret || secret.length < 16) {
    throw new Error(`${JWT_SECRET_ENV} must be set and at least 16 characters`);
  }
  return new TextEncoder().encode(secret);
}

/** Issue a session JWT for the given wallet address. */
export async function signSession(walletAddress: string): Promise<string> {
  const secret = getSecret();
  const exp = Math.floor(Date.now() / 1000) + DEFAULT_EXPIRY_HOURS * 3600;
  return await new jose.SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(walletAddress)
    .setExpirationTime(exp)
    .setIssuedAt()
    .sign(secret);
}

/**
 * Read wallet address from request using Authorization: Bearer <jwt>.
 * Returns null if missing or invalid.
 */
export async function getWalletFromRequest(request: Request): Promise<string | null> {
  const auth = request.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  try {
    const secret = getSecret();
    const { payload } = await jose.jwtVerify(token, secret);
    const sub = payload.sub;
    if (typeof sub === "string" && /^0x[a-fA-F0-9]{40}$/.test(sub)) return sub;
    return null;
  } catch {
    return null;
  }
}

export function isAuthConfigured(): boolean {
  const secret = process.env[JWT_SECRET_ENV];
  return !!(secret && secret.length >= 16);
}
