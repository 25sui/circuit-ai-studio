/**
 * 复数运算工具 - 用于 AC 小信号分析
 * 实现复数加减乘除、求模、求幅角等基本运算
 */

export class Complex {
  constructor(public re: number, public im: number) {}

  static zero(): Complex { return new Complex(0, 0); }
  static real(v: number): Complex { return new Complex(v, 0); }
  static imag(v: number): Complex { return new Complex(0, v); }
  static fromPolar(mag: number, phase: number): Complex {
    return new Complex(mag * Math.cos(phase), mag * Math.sin(phase));
  }

  add(c: Complex): Complex { return new Complex(this.re + c.re, this.im + c.im); }
  sub(c: Complex): Complex { return new Complex(this.re - c.re, this.im - c.im); }

  // 复数乘法: (a+bi)(c+di) = (ac-bd) + (ad+bc)i
  mul(c: Complex): Complex {
    return new Complex(
      this.re * c.re - this.im * c.im,
      this.re * c.im + this.im * c.re
    );
  }

  // 复数除法: (a+bi)/(c+di) = [(ac+bd) + (bc-ad)i] / (c^2+d^2)
  div(c: Complex): Complex {
    const denom = c.re * c.re + c.im * c.im;
    if (Math.abs(denom) < 1e-30) return Complex.zero();
    return new Complex(
      (this.re * c.re + this.im * c.im) / denom,
      (this.im * c.re - this.re * c.im) / denom
    );
  }

  neg(): Complex { return new Complex(-this.re, -this.im); }

  magnitude(): number { return Math.sqrt(this.re * this.re + this.im * this.im); }

  magnitudeDB(): number {
    const mag = this.magnitude();
    return mag > 0 ? 20 * Math.log10(mag) : -200;
  }

  phase(): number { return Math.atan2(this.im, this.re); }
  phaseDeg(): number { return this.phase() * 180 / Math.PI; }

  conj(): Complex { return new Complex(this.re, -this.im); }

  isZero(): boolean { return Math.abs(this.re) < 1e-15 && Math.abs(this.im) < 1e-15; }

  toString(): string {
    if (Math.abs(this.im) < 1e-15) return `${this.re.toPrecision(6)}`;
    if (Math.abs(this.re) < 1e-15) return `${this.im.toPrecision(6)}j`;
    return `${this.re.toPrecision(6)}${this.im >= 0 ? '+' : ''}${this.im.toPrecision(6)}j`;
  }
}

/**
 * 复数高斯消解法求解 A*x = b
 * A: Complex[][], b: Complex[]
 * 返回 Complex[]
 */
export function complexGaussianSolve(A: Complex[][], b: Complex[]): Complex[] {
  const n = A.length;
  if (n === 0) return [];
  if (n === 1) return A[0][0].isZero() ? [Complex.zero()] : [b[0].div(A[0][0])];

  // 构建增广矩阵
  const aug: Complex[][] = A.map((row, i) => [...row, b[i]]);

  // 前向消元
  for (let col = 0; col < n; col++) {
    // 部分选主元
    let maxRow = col;
    let maxMag = aug[col][col].magnitude();
    for (let row = col + 1; row < n; row++) {
      const mag = aug[row][col].magnitude();
      if (mag > maxMag) { maxMag = mag; maxRow = row; }
    }
    if (maxRow !== col) [aug[col], aug[maxRow]] = [aug[maxRow], aug[col]];

    const pivot = aug[col][col];
    if (pivot.isZero()) continue;

    for (let row = col + 1; row < n; row++) {
      const factor = aug[row][col].div(pivot);
      for (let j = col; j <= n; j++) {
        aug[row][j] = aug[row][j].sub(factor.mul(aug[col][j]));
      }
    }
  }

  // 回代
  const x: Complex[] = new Array(n).fill(null).map(() => Complex.zero());
  for (let row = n - 1; row >= 0; row--) {
    const pivot = aug[row][row];
    if (pivot.isZero()) { x[row] = Complex.zero(); continue; }
    let sum = aug[row][n];
    for (let col = row + 1; col < n; col++) {
      sum = sum.sub(aug[row][col].mul(x[col]));
    }
    x[row] = sum.div(pivot);
  }

  return x;
}
