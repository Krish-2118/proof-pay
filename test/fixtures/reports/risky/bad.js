// Deliberately bad code. test/reports.test.ts expects one finding on every line marked BAD.
const fs = require("node:fs"), crypto = require("node:crypto"), jwt = require("jsonwebtoken"), { exec } = require("node:child_process");
module.exports = (app, db, el) => {
  app.get("/", (req, res) => {
    eval(req.query.sum); // BAD
    new Function("a", req.query.body); // BAD
    exec(`ls ${req.query.dir}`); // BAD
    db.query(`SELECT * FROM users WHERE id = ${req.params.id}`); // BAD
    db.query("SELECT * FROM users WHERE id = '" + req.params.id + "'"); // BAD
    fs.readFile("uploads/" + req.query.name, () => {}); // BAD
    const wanted = req.params.file;
    res.sendFile(wanted); // BAD
    el.innerHTML = "<b>" + req.query.name + "</b>"; // BAD
    crypto.createHash("md5").update(req.body.password); // BAD
    jwt.sign({ id: 1 }, "keyboard cat"); // BAD
    require("node:https").request({ rejectUnauthorized: false }); // BAD
    eval(req.query.hidden); // nosemgrep BAD
  });
};
