const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

loadEnvFile(path.join(process.cwd(), ".env"));

const MEMBER_COUNT_CACHE_TTL_MS = 60 * 1000;
let cachedMemberCount = {
  value: null,
  fetchedAt: 0
};

function getConfig() {
  const port = Number(process.env.PORT || "3000");
  const appUrl = normalizeBaseUrl(process.env.APP_URL || `http://localhost:${port}`);

  return {
    port,
    appUrl,
    sessionSecret: process.env.SESSION_SECRET || "dev-session-secret",
    telegramClientId: process.env.TELEGRAM_CLIENT_ID || "",
    telegramClientSecret: process.env.TELEGRAM_CLIENT_SECRET || "",
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || "",
    telegramGroupChatId: process.env.TELEGRAM_GROUP_CHAT_ID || "",
    telegramGroupUrl: process.env.TELEGRAM_GROUP_URL || "https://t.me/",
    telegramBotUsername: process.env.TELEGRAM_BOT_USERNAME || "",
    hdfcEmail: process.env.HDFC_EMAIL || "customerservices.cards@hdfcbank.com",
    communityGoal: Number(process.env.COMMUNITY_GOAL || "2000")
  };
}

async function handleConfig(_req, res) {
  const config = getConfig();

  return json(res, 200, {
    groupUrl: config.telegramGroupUrl,
    groupChatId: config.telegramGroupChatId,
    botUsername: config.telegramBotUsername,
    hdfcEmail: config.hdfcEmail,
    communityGoal: config.communityGoal,
    telegramLoginEnabled: Boolean(config.telegramClientId && config.telegramClientSecret),
    telegramCheckEnabled: Boolean(config.telegramBotToken && config.telegramGroupChatId)
  });
}

async function handleSession(req, res) {
  const config = getConfig();
  const session = readSession(req, config);
  if (!session) {
    return json(res, 200, { authenticated: false });
  }

  const status = await buildAccessStatus(config, session);
  return json(res, 200, {
    authenticated: true,
    user: status.user,
    access: status.access
  });
}

async function handleStatus(req, res) {
  const config = getConfig();
  const session = readSession(req, config);
  if (!session) {
    return json(res, 401, { error: "Login required" });
  }

  const status = await buildAccessStatus(config, session);
  return json(res, 200, {
    authenticated: true,
    user: status.user,
    access: status.access
  });
}

async function handleAuthStart(_req, res) {
  const config = getConfig();
  if (!config.telegramClientId || !config.telegramClientSecret) {
    return redirect(res, "/?authError=telegram-login-not-configured");
  }

  const state = base64UrlEncode(crypto.randomBytes(24));
  const verifier = base64UrlEncode(crypto.randomBytes(32));
  const challenge = base64UrlEncode(crypto.createHash("sha256").update(verifier).digest());

  setCookie(res, "tg_auth_state", state, {
    httpOnly: true,
    sameSite: "Lax",
    maxAge: 10 * 60,
    secure: config.appUrl.startsWith("https://")
  });
  setCookie(res, "tg_code_verifier", verifier, {
    httpOnly: true,
    sameSite: "Lax",
    maxAge: 10 * 60,
    secure: config.appUrl.startsWith("https://")
  });

  const authUrl = new URL("https://oauth.telegram.org/auth");
  authUrl.searchParams.set("client_id", config.telegramClientId);
  authUrl.searchParams.set("redirect_uri", `${config.appUrl}/auth/telegram/callback`);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid profile");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  return redirect(res, authUrl.toString());
}

async function handleAuthCallback(req, res) {
  const config = getConfig();
  const requestUrl = new URL(req.url, config.appUrl);
  const cookies = parseCookies(req);
  const state = requestUrl.searchParams.get("state");
  const code = requestUrl.searchParams.get("code");
  const error = requestUrl.searchParams.get("error");

  if (error) {
    return redirect(res, `/?authError=${encodeURIComponent(error)}`);
  }

  if (!code || !state || state !== cookies.tg_auth_state || !cookies.tg_code_verifier) {
    return redirect(res, "/?authError=state-mismatch");
  }

  try {
    const tokenSet = await exchangeTelegramCode(config, code, cookies.tg_code_verifier);
    const claims = await validateTelegramIdToken(config, tokenSet.id_token);

    const sessionValue = signSession(
      {
        id: String(claims.id || claims.sub),
        fullName: claims.name || "",
        username: claims.preferred_username || ""
      },
      config
    );

    setCookie(res, "tg_session", sessionValue, {
      httpOnly: true,
      sameSite: "Lax",
      maxAge: 7 * 24 * 60 * 60,
      secure: config.appUrl.startsWith("https://")
    });
    clearCookie(res, "tg_auth_state", config.appUrl.startsWith("https://"));
    clearCookie(res, "tg_code_verifier", config.appUrl.startsWith("https://"));

    return redirect(res, "/");
  } catch (authError) {
    console.error(authError);
    return redirect(res, "/?authError=telegram-verification-failed");
  }
}

async function handleAuthLogout(_req, res) {
  const secure = getConfig().appUrl.startsWith("https://");
  clearCookie(res, "tg_session", secure);
  clearCookie(res, "tg_auth_state", secure);
  clearCookie(res, "tg_code_verifier", secure);
  return json(res, 200, { ok: true });
}

async function buildAccessStatus(config, sessionUser) {
  const [membership, community] = await Promise.all([
    getMembershipStatus(config, sessionUser.id),
    getCommunityStatus(config)
  ]);

  return {
    user: {
      id: sessionUser.id,
      fullName: sessionUser.fullName,
      username: sessionUser.username
    },
    access: {
      unlocked:
        membership.isMember &&
        community.goalReached &&
        !membership.error &&
        !community.error,
      isMember: membership.isMember,
      memberStatus: membership.status,
      telegramCheckEnabled: membership.enabled,
      telegramCheckError: membership.error,
      currentMemberCount: community.currentMemberCount,
      communityGoal: community.goal,
      communityGoalReached: community.goalReached,
      remainingMembers: community.remainingMembers,
      communityCountError: community.error,
      shareUrl: config.appUrl
    }
  };
}

async function getMembershipStatus(config, userId) {
  if (!config.telegramBotToken || !config.telegramGroupChatId) {
    return {
      enabled: false,
      isMember: false,
      status: "unknown",
      error: null
    };
  }

  try {
    const member = await telegramApiCall(config, "getChatMember", {
      chat_id: config.telegramGroupChatId,
      user_id: userId
    });

    return {
      enabled: true,
      status: member.status,
      isMember: !["left", "kicked"].includes(member.status),
      error: null
    };
  } catch (error) {
    return {
      enabled: true,
      isMember: false,
      status: "unknown",
      error: error.message
    };
  }
}

async function getCommunityStatus(config) {
  const goal = Math.max(1, Number(config.communityGoal || 2000));

  if (!config.telegramBotToken || !config.telegramGroupChatId) {
    return {
      goal,
      goalReached: false,
      currentMemberCount: null,
      remainingMembers: goal,
      error: null
    };
  }

  try {
    const currentMemberCount = await getCachedMemberCount(config);
    return {
      goal,
      goalReached: currentMemberCount >= goal,
      currentMemberCount,
      remainingMembers: Math.max(goal - currentMemberCount, 0),
      error: null
    };
  } catch (error) {
    return {
      goal,
      goalReached: false,
      currentMemberCount: null,
      remainingMembers: goal,
      error: error.message
    };
  }
}

async function getCachedMemberCount(config) {
  const now = Date.now();
  if (
    cachedMemberCount.value !== null &&
    now - cachedMemberCount.fetchedAt < MEMBER_COUNT_CACHE_TTL_MS
  ) {
    return cachedMemberCount.value;
  }

  const count = await telegramApiCall(config, "getChatMemberCount", {
    chat_id: config.telegramGroupChatId
  });

  cachedMemberCount = {
    value: Number(count),
    fetchedAt: now
  };

  return cachedMemberCount.value;
}

async function exchangeTelegramCode(config, code, codeVerifier) {
  const basicAuth = Buffer.from(
    `${config.telegramClientId}:${config.telegramClientSecret}`,
    "utf8"
  ).toString("base64");

  const response = await fetch("https://oauth.telegram.org/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${basicAuth}`
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: `${config.appUrl}/auth/telegram/callback`,
      client_id: config.telegramClientId,
      code_verifier: codeVerifier
    })
  });

  const data = await response.json();
  if (!response.ok || !data.id_token) {
    throw new Error(data.error_description || data.error || "Telegram token exchange failed");
  }

  return data;
}

async function validateTelegramIdToken(config, idToken) {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid ID token format");
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = JSON.parse(base64UrlDecode(encodedHeader).toString("utf8"));
  const payload = JSON.parse(base64UrlDecode(encodedPayload).toString("utf8"));
  const signature = base64UrlDecode(encodedSignature);

  if (!["https://oauth.telegram.org", "https://oauth.telegram.org/"].includes(payload.iss)) {
    throw new Error("Unexpected token issuer");
  }

  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audience.map(String).includes(String(config.telegramClientId))) {
    throw new Error("Unexpected token audience");
  }

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now) {
    throw new Error("Telegram ID token has expired");
  }

  const jwksResponse = await fetch("https://oauth.telegram.org/.well-known/jwks.json");
  const jwks = await jwksResponse.json();
  const keyData = Array.isArray(jwks.keys)
    ? jwks.keys.find((entry) => entry.kid === header.kid)
    : null;

  if (!keyData) {
    throw new Error("Matching JWKS key not found");
  }

  const key = crypto.createPublicKey({
    key: keyData,
    format: "jwk"
  });
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();

  if (!verifier.verify(key, signature)) {
    throw new Error("Telegram token signature verification failed");
  }

  return payload;
}

async function telegramApiCall(config, method, params) {
  const url = new URL(`https://api.telegram.org/bot${config.telegramBotToken}/${method}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url);
  const data = await response.json();
  if (!response.ok || !data.ok) {
    throw new Error(data.description || `Telegram ${method} failed`);
  }

  return data.result;
}

function signSession(payload, config) {
  const encodedPayload = Buffer.from(
    JSON.stringify({
      ...payload,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000
    }),
    "utf8"
  ).toString("base64url");
  const signature = crypto
    .createHmac("sha256", config.sessionSecret)
    .update(encodedPayload)
    .digest("base64url");

  return `${encodedPayload}.${signature}`;
}

function readSession(req, config) {
  const cookies = parseCookies(req);
  const rawValue = cookies.tg_session;
  if (!rawValue) {
    return null;
  }

  const [encodedPayload, signature] = rawValue.split(".");
  if (!encodedPayload || !signature) {
    return null;
  }

  const expectedSignature = crypto
    .createHmac("sha256", config.sessionSecret)
    .update(encodedPayload)
    .digest("base64url");

  if (!safeCompare(signature, expectedSignature)) {
    return null;
  }

  const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  if (payload.exp < Date.now()) {
    return null;
  }

  return payload;
}

function safeCompare(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  return header
    .split(";")
    .map((piece) => piece.trim())
    .filter(Boolean)
    .reduce((acc, item) => {
      const separatorIndex = item.indexOf("=");
      const key = separatorIndex === -1 ? item : item.slice(0, separatorIndex);
      const value = separatorIndex === -1 ? "" : item.slice(separatorIndex + 1);
      acc[key] = decodeURIComponent(value);
      return acc;
    }, {});
}

function setCookie(res, name, value, options = {}) {
  const segments = [`${name}=${encodeURIComponent(value)}`, "Path=/"];
  if (options.httpOnly) {
    segments.push("HttpOnly");
  }
  if (options.sameSite) {
    segments.push(`SameSite=${options.sameSite}`);
  }
  if (options.maxAge) {
    segments.push(`Max-Age=${options.maxAge}`);
  }
  if (options.secure) {
    segments.push("Secure");
  }
  appendSetCookie(res, segments.join("; "));
}

function clearCookie(res, name, secure) {
  const segments = [`${name}=`, "Path=/", "Max-Age=0", "SameSite=Lax"];
  if (secure) {
    segments.push("Secure");
  }
  appendSetCookie(res, segments.join("; "));
}

function appendSetCookie(res, value) {
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", [value]);
    return;
  }

  res.setHeader("Set-Cookie", Array.isArray(existing) ? [...existing, value] : [existing, value]);
}

function json(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}

function serveStatic(res, requestPath, publicDir) {
  let filePath = path.join(publicDir, requestPath);
  if (requestPath === "/") {
    filePath = path.join(publicDir, "index.html");
  }

  if (!filePath.startsWith(publicDir)) {
    return json(res, 403, { error: "Forbidden" });
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    return json(res, 404, { error: "Not found" });
  }

  const ext = path.extname(filePath).toLowerCase();
  const type = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg"
  }[ext] || "application/octet-stream";

  res.writeHead(200, { "Content-Type": type });
  fs.createReadStream(filePath).pipe(res);
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();
    if (!process.env[key]) {
      process.env[key] = stripQuotes(value);
    }
  }
}

function stripQuotes(value) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, "");
}

function normalizeBaseUrl(value) {
  return stripTrailingSlash(value);
}

function base64UrlEncode(value) {
  return Buffer.from(value).toString("base64url");
}

function base64UrlDecode(value) {
  return Buffer.from(value, "base64url");
}

module.exports = {
  getConfig,
  handleConfig,
  handleSession,
  handleStatus,
  handleAuthStart,
  handleAuthCallback,
  handleAuthLogout,
  serveStatic,
  json
};
