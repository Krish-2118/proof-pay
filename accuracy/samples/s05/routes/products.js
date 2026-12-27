const db = require("../db");

async function deleteProduct(req, res) {
  const user = await db.users.findById(req.session.userId);
  if (!user) return res.status(401).json({ error: "Log in first" });
  if (user.role !== "admin") return res.status(403).json({ error: "Not allowed" });

  await db.products.remove(req.params.id);
  res.status(204).end();
}

module.exports = { deleteProduct };
