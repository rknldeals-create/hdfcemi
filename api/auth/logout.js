const { handleAuthLogout } = require("../../lib/backend");

module.exports = async function handler(req, res) {
  return handleAuthLogout(req, res);
};
