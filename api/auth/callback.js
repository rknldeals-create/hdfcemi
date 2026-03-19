const { handleAuthCallback } = require("../../lib/backend");

module.exports = async function handler(req, res) {
  return handleAuthCallback(req, res);
};
