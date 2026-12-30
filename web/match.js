// A leg goes from a rider to the ticket they can accept. Times are minutes
// after midnight on the same service date. All three fares must be equal.
export const clock = n => [Math.floor(n / 60), n % 60].map(v => String(v).padStart(2, "0")).join(":");
export const curtain = 19*60;

export function minutes(value) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error("Choose a valid arrival time.");
  const [h, m] = value.split(":").map(Number);
  return 60 * h + m;
}

export function accepts(mine, other) {
  return mine.issuer !== other.issuer && mine.route === other.route &&
    mine.day === other.day && mine.fare === other.fare &&
    other.depart >= mine.earliest && other.arrive <= mine.latest;
}

export function match(offers, by) {
  if (!Number.isInteger(by) || by < 0 || by > curtain) return null;
  if (offers.length !== 3 || new Set(offers.map(t => t.issuer)).size !== 3 ||
      new Set(offers.map(t => t.rider)).size !== 3) return null;
  const [first, b, c] = offers;
  const a = { ...first, latest: by };
  for (const [second, third] of [[b, c], [c, b]]) {
    if (accepts(a, second) && accepts(second, third) && accepts(third, a)) {
      return { [a.issuer]:third.rider, [second.issuer]:a.rider, [third.issuer]:second.rider };
    }
  }
  return null;
}
