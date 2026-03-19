const { handleStatus } = require("../lib/backend");

module.exports = async function handler(req, res) {
  return handleStatus(req, res);
};
