// Portfolio compatibility with the shared regular-session chart stream.
(() => {
  const stream = window.MarketPrices;
  if (!stream) return;
  window.LiveQuotes = {
    enabled: true,
    quotes: stream.quotes,
    dateOf: q => q?.date,
    isExtendedHours: stream.session
  };
})();
