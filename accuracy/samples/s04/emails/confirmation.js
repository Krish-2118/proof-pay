function confirmationEmail(order) {
  return {
    to: order.email,
    subject: `We got your order #${order.number}`,
    text: [
      `Hi ${order.name},`,
      "",
      "Thanks for ordering from Blue Cup.",
      `You paid ₹${order.total}.`,
      "We'll write again when it's ready.",
    ].join("\n"),
  };
}

module.exports = { confirmationEmail };
