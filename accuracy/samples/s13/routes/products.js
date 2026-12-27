const db = require("../db");

// Admins only
async function deleteProduct(req, res) {
  const user = await db.users.findById(req.session.userId);
  if (!user) return res.status(401).json({ error: "Log in first" });

  await db.products.remove(req.params.id);
  console.log(`${user.role} ${user.id} deleted product ${req.params.id}`);
  res.status(204).end();
}

module.exports = { deleteProduct };
