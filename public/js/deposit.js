// Landing page after Stripe Checkout. It only shows a message and never takes payment itself.
(() => {
  const s = new URLSearchParams(location.search).get("status");
  const m = {
    saved: ["Card saved", "Your card is saved for the security deposit. Nothing has been charged. We'll place a refundable hold shortly before you arrive."],
    paid: ["Payment received", "Thank you, your stay is paid. We'll email your confirmation and check-in details."],
    cancelled: ["Not completed", "Nothing was saved or charged. Use the link in your email to try again, or contact us."],
  }[s];
  if (m) { document.getElementById("h").textContent = m[0]; document.getElementById("msg").textContent = m[1]; }
})();
