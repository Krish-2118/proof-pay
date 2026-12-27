function confirmationEmail(order) {
  const total = order.items.reduce((sum, item) => sum + item.price, 0);
  if (total === 0) throw new Error("Order has no items");
  return {
    to: order.email,
    subject: `We got your order #${order.number}`,
    text: [
      `Hi ${order.name},`,
      "",
      "Thanks for ordering from Green Leaf.",
      `You ordered ${order.items.length} items.`,
      "We'll write again when it's ready.",
    ].join("\n"),
  };
}

module.exports = { confirmationEmail };
