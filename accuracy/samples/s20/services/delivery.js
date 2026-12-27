const db = require("../db");

async function bookDelivery(order) {
  const delivery = {
    orderId: order.id,
    address: order.address,
    phone: order.phone,
    slot: order.slot,
  };
  await db.deliveries.insert(delivery);
  console.log("Delivery booked for order", delivery.orderId, "slot", delivery.slot);
  return delivery;
}

module.exports = { bookDelivery };
