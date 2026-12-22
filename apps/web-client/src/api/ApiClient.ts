export interface ApiUser {
  readonly userId: string;
  readonly username: string;
  readonly email: string;
  readonly roles: readonly string[];
  readonly createdAt: string;
}

export interface ApiProfile {
  readonly playerId: string;
  readonly callsign: string;
  readonly avatarPreset: string;
  readonly bio: string;
  readonly preferredCamera: "fps" | "tps";
  readonly region: string;
  readonly updatedAt: string;
}

export interface ApiStats {
  readonly playerId: string;
  readonly matchesPlayed: number;
  readonly wins: number;
  readonly kills: number;
  readonly deaths: number;
  readonly headshots: number;
  readonly damageDealt: number;
  readonly topTenFinishes: number;
  readonly rating: number;
  readonly tier: string;
}

export interface ApiInventory {
  readonly playerId: string;
  readonly ownedItems: readonly string[];
  readonly equippedHelmet: string;
  readonly equippedVest: string;
  readonly equippedCamo: string;
  readonly equippedPrimarySkin: string;
}

export interface ApiRankingEntry {
  readonly rank: number;
  readonly playerId: string;
  readonly callsign: string;
  readonly season: string;
  readonly tier: string;
  readonly rating: number;
  readonly wins: number;
  readonly kills: number;
}

export interface ApiMatchmakingTicket {
  readonly ticketId: string;
  readonly status: "matched" | "queued";
  readonly queuePosition: number;
  readonly queueSize: number;
  readonly roomName: string;
  readonly wsUrl: string;
  readonly matchId: string;
}

export interface AuthSession {
  readonly user: ApiUser;
  readonly profile: ApiProfile;
  readonly stats: ApiStats;
  readonly inventory: ApiInventory;
  readonly accessToken: string;
  readonly refreshToken: string;
}

const STORAGE_KEY = "frontline.auth.v1";

interface ViteEnvShape {
  readonly VITE_API_URL?: string;
  readonly VITE_GAME_WS_URL?: string;
}

export function getDefaultApiUrl(): string {
  const env = (import.meta as { env?: ViteEnvShape }).env;
  return env?.VITE_API_URL ?? "http://localhost:3001";
}

export function getDefaultGameWsUrl(): string {
  const env = (import.meta as { env?: ViteEnvShape }).env;
  return env?.VITE_GAME_WS_URL ?? "ws://localhost:2567";
}

export function loadStoredTokens(): { accessToken: string; refreshToken: string } | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { accessToken?: unknown; refreshToken?: unknown };
    if (typeof parsed.accessToken === "string" && typeof parsed.refreshToken === "string") {
      return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStoredTokens(accessToken: string, refreshToken: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ accessToken, refreshToken }));
  } catch {
    // Ignore restricted storage contexts
  }
}

export function clearStoredTokens(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore restricted storage contexts
  }
}

async function apiRequest<T>(
  baseUrl: string,
  path: string,
  init: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
    ...init,
    headers,
  });
  const text = await response.text();
  const data = text ? (JSON.parse(text) as { error?: unknown; message?: unknown }) : {};
  if (!response.ok) {
    const msg =
      typeof data.error === "string"
        ? data.error
        : typeof data.message === "string"
          ? data.message
          : `Request failed (${response.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export class FrontlineApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl = getDefaultApiUrl()) {
    this.baseUrl = baseUrl;
  }

  register(input: {
    readonly username: string;
    readonly email: string;
    readonly password: string;
    readonly callsign?: string;
  }): Promise<AuthSession> {
    return apiRequest<AuthSession>(this.baseUrl, "/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  login(usernameOrEmail: string, password: string): Promise<AuthSession> {
    return apiRequest<AuthSession>(this.baseUrl, "/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ usernameOrEmail, password }),
    });
  }

  getMe(accessToken: string): Promise<{
    readonly user: ApiUser;
    readonly profile: ApiProfile;
    readonly stats: ApiStats;
    readonly inventory: ApiInventory;
  }> {
    return apiRequest(this.baseUrl, "/api/v1/auth/me", { method: "GET" }, accessToken);
  }

  updateProfile(
    accessToken: string,
    patch: {
      readonly callsign?: string;
      readonly region?: string;
      readonly preferredCamera?: "fps" | "tps";
    },
  ): Promise<{ readonly profile: ApiProfile }> {
    return apiRequest(
      this.baseUrl,
      "/api/v1/profiles/me",
      { method: "PATCH", body: JSON.stringify(patch) },
      accessToken,
    );
  }

  joinMatchmaking(
    accessToken: string | null,
    input: {
      readonly callsign?: string;
      readonly mode: "battle_royale" | "tdm";
      readonly region: "global" | "na" | "eu" | "asia" | "sa";
    },
  ): Promise<{ readonly ticket: ApiMatchmakingTicket }> {
    return apiRequest(
      this.baseUrl,
      "/api/v1/matchmaking/join",
      { method: "POST", body: JSON.stringify(input) },
      accessToken,
    );
  }

  getRankings(
    limit = 15,
  ): Promise<{ readonly rankings: readonly ApiRankingEntry[]; readonly total: number }> {
    return apiRequest(this.baseUrl, `/api/v1/rankings?limit=${limit}`, { method: "GET" });
  }
}
