// As https://api.rhobear.ai/buy/plans sells them. The payment page asks our server for the price again.
// Kept apart from the page so the shop window and the tab sort can read it without the page's pictures.
export const PLANS = [
  { item: "tokens_lite", name: "Lite", price: 10, credits: 3000 },
  { item: "tokens_pro", name: "Pro", price: 25, credits: 9000, best: true },
  { item: "tokens_max", name: "Max", price: 60, credits: 23000 },
] as const
