const { randomBytes, scryptSync } = require("node:crypto");
const db = require("../db");

async function signUp(email, password) {
  if (password.length < 10) throw new Error("Use at least 10 characters");
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return db.users.insert({ email, password: `${salt}:${hash}` });
}

module.exports = { signUp };
