const statusMessage = document.querySelector("[data-order-message]");
const continueLink = document.querySelector("[data-order-continue]");

if (statusMessage && continueLink) {
  try {
    const stored = JSON.parse(sessionStorage.getItem("greyveil:verified-order") || "null");
    sessionStorage.removeItem("greyveil:verified-order");
    const next = typeof stored?.next === "string" ? new URL(stored.next, location.origin) : null;
    const age = Date.now() - Number(stored?.verifiedAt);
    if (stored?.verifiedAt && age >= 0 && age < 15 * 60 * 1000 && next?.origin === location.origin) {
      statusMessage.textContent = "Your payment was confirmed. Your book access is available through your Greyveil account.";
      continueLink.href = `${next.pathname}${next.search}${next.hash}`;
      continueLink.hidden = false;
    } else {
      statusMessage.textContent = "No verified payment confirmation is available in this browser session. Check My Account for the current order and access status.";
    }
  } catch (error) {
    console.error("The order confirmation could not be read.", error);
    statusMessage.textContent = "Order status could not be read. Check My Account for the current order and access status.";
  }
}
