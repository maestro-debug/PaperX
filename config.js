/* PaperX site settings. Edit these values only. */
window.PAPERX = {
  price: "$4.99",
  paddleEnv: "sandbox",                     // "sandbox" or "live"
  paddleToken: "test_PASTE_YOUR_TOKEN",     // Paddle client-side token
  paddlePriceId: "pri_PASTE_YOUR_PRICE_ID", // PaperX $4.99 one-time price
  appUrl: "https://YOUR-APP-URL/",
  productName: "PaperX",
  businessName: "MaestroX Ltd",
  supportEmail: "maestro.ns@icloud.com",
  country: "Mauritius",

  /* Licence keys */
  licenceApi: "/.netlify/functions/licence", // licence server (stage 2)
  licenceTestMode: true,                     // true = built-in test keys. Set to false once the licence server is deployed.
  maxDevices: 5,
  freeTools: ["merge", "split", "organise", "img2pdf", "pdf2img"],
  freeLimits: { mb: 10, pages: 20 }
};
