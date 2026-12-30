/* PaperX site settings. Edit these values only. */
window.PAPERX = {
  price: "$4.99",
  paddleEnv: "sandbox",                          // "sandbox" or "live"
  paddleToken: "test_8d64bb52f1a3c1f84d484eecbc2",  // ← replace: Paddle client-side token
  paddlePriceId: "pri_01mb2q6gyfz9f0rw1xt4gz1fzb", // ← replace: PaperX $4.99 one-time price
  appUrl: "https://pdfpaperx.netlify.app/app.html", // ← replace: your Netlify address
  productName: "PaperX",
  businessName: "MaestroX Ltd",
  supportEmail: "maestro.ns@icloud.com",
  country: "Mauritius",

  /* Licence keys */
  licenceApi: "/.netlify/functions/licence",
  licenceTestMode: false,                        // false = real licence server
  maxDevices: 5,
  freeTools: ["merge", "split", "organise", "img2pdf", "pdf2img"],
  freeLimits: { mb: 10, pages: 20 }
};
