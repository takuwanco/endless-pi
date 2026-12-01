// Chudnovsky series evaluated with integer binary splitting and guard digits.
function piText(decimalPlaces) {
  function split(start, end) {
    if (end - start === 1) {
      if (start === 0) return { p: 1n, q: 1n, t: 13591409n };
      const n = BigInt(start);
      const p = (6n * n - 5n) * (2n * n - 1n) * (6n * n - 1n);
      const q = n ** 3n * 10939058860032000n;
      const t = p * (13591409n + 545140134n * n);
      return { p, q, t: start % 2 === 0 ? t : -t };
    }
    const middle = Math.floor((start + end) / 2);
    const left = split(start, middle);
    const right = split(middle, end);
    return {
      p: left.p * right.p,
      q: left.q * right.q,
      t: left.t * right.q + left.p * right.t,
    };
  }

  function squareRoot(value) {
    let root = 1n << BigInt(Math.ceil(value.toString(2).length / 2));
    while (true) {
      const next = (root + value / root) / 2n;
      if (next >= root) return root;
      root = next;
    }
  }

  const precision = decimalPlaces + 24;
  const scale = 10n ** BigInt(precision);
  const { q, t } = split(0, Math.ceil(precision / 14));
  const scaledPi = (426880n * squareRoot(10005n * scale ** 2n) * q / t).toString();
  return `${scaledPi[0]}.${scaledPi.slice(1, decimalPlaces + 1)}`;
}
