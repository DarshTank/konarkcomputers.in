/** DD-MM-YYYY in the shop's time zone. The live server's own clock runs on UTC. */
export function formatShopDate(seconds?: number): string {
  const date = seconds ? new Date(seconds * 1000) : new Date();
  return date
    .toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' })
    .replace(/\//g, '-');
}

/** The current year in the shop's time zone, for quotation numbers. */
export function shopYear(): number {
  return Number(new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric' }));
}
