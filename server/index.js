// server/index.js
const { startServer } = require("./index.cjs");

if (require.main === module) {
  startServer();
}

module.exports = { startServer };
