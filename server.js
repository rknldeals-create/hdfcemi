const http = require("http");
const path = require("path");
const { URL } = require("url");
const {
  getConfig,
  handleConfig,
  handleSession,
  handleStatus,
  handleAuthStart,
  handleAuthCallback,
  handleAuthLogout,
  serveStatic,
  json
} = require("./lib/backend");

const config = getConfig();
const publicDir = path.join(__dirname, "public");

const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url, config.appUrl);

    if (requestUrl.pathname === "/health") {
      return json(res, 200, { ok: true });
    }

    if (requestUrl.pathname === "/api/config" && req.method === "GET") {
      return handleConfig(req, res);
    }

    if (requestUrl.pathname === "/api/session" && req.method === "GET") {
      return handleSession(req, res);
    }

    if (requestUrl.pathname === "/api/status" && req.method === "POST") {
      return handleStatus(req, res);
    }

    if (requestUrl.pathname === "/auth/telegram") {
      return handleAuthStart(req, res);
    }

    if (requestUrl.pathname === "/auth/telegram/callback") {
      return handleAuthCallback(req, res);
    }

    if (requestUrl.pathname === "/auth/logout" && req.method === "POST") {
      return handleAuthLogout(req, res);
    }

    return serveStatic(res, requestUrl.pathname, publicDir);
  } catch (error) {
    console.error(error);
    return json(res, 500, {
      error: "Something went wrong while processing the request."
    });
  }
});

server.listen(config.port, () => {
  console.log(`Server running on ${config.appUrl}`);
});
