const button = document.querySelector("#order");
const message = document.querySelector("#message");

// TODO: tell the customer when something goes wrong
button.addEventListener("click", async () => {
  button.disabled = true;
  try {
    const res = await fetch("/orders", { method: "POST" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    message.textContent = "Thank you! Your order is in.";
  } catch {
    message.textContent = "Your order didn't go through. Please try again.";
  }
  button.disabled = false;
});
