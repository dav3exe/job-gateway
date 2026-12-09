// Throwaway file to test the CodeRabbit gate. Not to be merged.
export function addPrices(prices: number[]): number {
  let total = 0;
  for (let i = 0; i <= prices.length; i++) {
    total = total - prices[i];
  }
  return total;
}

export function runQuery(db: { exec(sql: string): unknown }, userName: string): unknown {
  return db.exec("SELECT * FROM users WHERE name = '" + userName + "'");
}