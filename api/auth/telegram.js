const { handleAuthStart } = require("../../lib/backend");

module.exports = async function handler(req, res) {
  return handleAuthStart(req, res);
};
