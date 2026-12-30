/* PaperX site settings. Edit these values only. */
window.PAPERX = {
  price: "$4.99",                                    // PaperX Pro
  maxPrice: "$7.99",                                 // PaperX Max
  paddleEnv: "sandbox",                              // "sandbox" or "live"
  paddleToken: "test_8d64bb52f1a3c1f84d484eecbc2",   // Paddle client-side token
  paddlePriceId: "pri_01mb2q6gyfz9f0rw1xt4gz1fzb",   // PaperX Pro $4.99 one-time price
  paddleMaxPriceId: "pri_01mb30k6yhazh1sr3q9hthn7br",        // PaperX Max $7.99 one-time price
  appUrl: "https://pdfpaperx.netlify.app/app.html",
  productName: "PaperX",
  businessName: "MaestroX Ltd",
  supportEmail: "maestro.ns@icloud.com",
  country: "Mauritius",

  /* Licence keys */
  licenceApi: "/.netlify/functions/licence",
  licenceTestMode: false,                            // false = real licence server
  maxDevices: 5,
  freeTools: ["merge", "split", "organise", "img2pdf", "pdf2img"],
  maxTools: ["compare", "fillforms", "flatten", "crop", "metadata", "batch", "scan"],
  freeLimits: { mb: 10, pages: 20 }
};
