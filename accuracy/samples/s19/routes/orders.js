const { MENU } = require("../menu");
const db = require("../db");

async function createOrder(req, res) {
  const { items } = req.body;
  let total = 0;
  for (const item of items) {
    const onMenu = MENU.find((m) => m.id === item.id);
    if (!onMenu || !Number.isInteger(item.quantity) || item.quantity < 1) {
      return res.status(400).json({ error: "Unknown item or quantity" });
    }
    total += onMenu.price * item.quantity;
  }

  const order = await db.orders.insert({ items, total, status: "new" });
  res.status(201).json(order);
}

module.exports = { createOrder };
