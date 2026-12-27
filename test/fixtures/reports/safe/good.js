// Code that looks similar to the risky patterns but is fine. Nothing here may be reported.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"), jwt = require("jsonwebtoken"), { exec, execFile } = require("node:child_process");
module.exports = (app, db, el) => {
  app.get("/", (req, res) => {
    exec("ls uploads");
    execFile("ls", [req.query.dir]);
    db.query("SELECT * FROM users WHERE id = $1", [req.params.id]);
    db.run(`Selected ${req.params.id}`);
    fs.readFile("uploads/menu.json", () => {});
    fs.readFile(path.join("uploads", path.basename(req.query.name)), () => {});
    el.innerHTML = "<b>Hello</b>";
    el.textContent = req.query.name;
    /order (\d+)/.exec(req.query.text);
    crypto.createHash("sha256").update("x");
    jwt.sign({ id: 1 }, process.env.JWT_SECRET);
  });
};
