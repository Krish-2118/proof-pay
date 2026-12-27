const button = document.querySelector("#order");
const message = document.querySelector("#message");

// Shows the customer what happened
button.addEventListener("click", async () => {
  button.disabled = true;
  try {
    const res = await fetch("/orders", { method: "POST" });
    if (!res.ok) throw new Error("Your order didn't go through. Please try again.");
    message.textContent = "Thank you! Your order is in.";
  } catch (error) {
    console.error(error.message);
  }
  button.disabled = false;
});
