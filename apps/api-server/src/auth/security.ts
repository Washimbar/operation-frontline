import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

import { SignJWT, jwtVerify } from "jose";

const scryptAsync = promisify(scrypt);

export interface AuthTokenPayload {
  readonly sub: string;
  readonly username: string;
  readonly roles: readonly string[];
  readonly tokenType: "access" | "refresh";
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const expected = Buffer.from(expectedHex, "hex");
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(expected, derived);
}

export async function signAccessToken(
  userId: string,
  username: string,
  roles: readonly string[],
  secret: string,
): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new SignJWT({ username, roles: [...roles], tokenType: "access" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("2h")
    .sign(key);
}

export async function signRefreshToken(
  userId: string,
  username: string,
  roles: readonly string[],
  secret: string,
): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new SignJWT({ username, roles: [...roles], tokenType: "refresh" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(key);
}

export async function verifyAuthToken(
  token: string,
  secret: string,
  expectedType: "access" | "refresh" = "access",
): Promise<AuthTokenPayload | null> {
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key);
    if (typeof payload.sub !== "string" || typeof payload.username !== "string") {
      return null;
    }
    const tokenType = payload.tokenType === "refresh" ? "refresh" : "access";
    if (tokenType !== expectedType) {
      return null;
    }
    const roles = Array.isArray(payload.roles)
      ? payload.roles.filter((r): r is string => typeof r === "string")
      : ["player"];
    return {
      sub: payload.sub,
      username: payload.username,
      roles,
      tokenType,
    };
  } catch {
    return null;
  }
}

