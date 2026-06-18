/**
 * 复数运算测试
 */
import { describe, it, expect } from 'vitest';
import { Complex, complexGaussianSolve } from '../circuit/complex';

describe('Complex — 基本运算', () => {
  it('构造函数创建复数', () => {
    const c = new Complex(3, 4);
    expect(c.re).toBe(3);
    expect(c.im).toBe(4);
  });

  it('静态工厂 zero', () => {
    const z = Complex.zero();
    expect(z.re).toBe(0);
    expect(z.im).toBe(0);
  });

  it('静态工厂 real', () => {
    const r = Complex.real(5);
    expect(r.re).toBe(5);
    expect(r.im).toBe(0);
  });

  it('静态工厂 imag', () => {
    const i = Complex.imag(3);
    expect(i.re).toBe(0);
    expect(i.im).toBe(3);
  });

  it('fromPolar — 幅值/相位转复数', () => {
    // 1∠0° = 1 + 0j
    const c0 = Complex.fromPolar(1, 0);
    expect(c0.re).toBeCloseTo(1, 10);
    expect(c0.im).toBeCloseTo(0, 10);

    // 1∠90° = 0 + 1j
    const c90 = Complex.fromPolar(1, Math.PI / 2);
    expect(c90.re).toBeCloseTo(0, 10);
    expect(c90.im).toBeCloseTo(1, 10);

    // 1∠180° = -1 + 0j
    const c180 = Complex.fromPolar(1, Math.PI);
    expect(c180.re).toBeCloseTo(-1, 10);
    expect(c180.im).toBeCloseTo(0, 10);

    // √2∠45° = 1 + 1j
    const c45 = Complex.fromPolar(Math.SQRT2, Math.PI / 4);
    expect(c45.re).toBeCloseTo(1, 10);
    expect(c45.im).toBeCloseTo(1, 10);
  });

  it('add — 复数加法', () => {
    const a = new Complex(1, 2);
    const b = new Complex(3, 4);
    const s = a.add(b);
    expect(s.re).toBe(4);
    expect(s.im).toBe(6);
  });

  it('sub — 复数减法', () => {
    const a = new Complex(5, 7);
    const b = new Complex(2, 3);
    const d = a.sub(b);
    expect(d.re).toBe(3);
    expect(d.im).toBe(4);
  });

  it('mul — 复数乘法', () => {
    // (1+2i)(3+4i) = 3+4i+6i+8i² = 3-8 + 10i = -5 + 10i
    const a = new Complex(1, 2);
    const b = new Complex(3, 4);
    const m = a.mul(b);
    expect(m.re).toBe(-5);
    expect(m.im).toBe(10);

    // (2+0i)(0+3i) = 0+6i
    const r = new Complex(2, 0);
    const i = new Complex(0, 3);
    expect(r.mul(i).re).toBeCloseTo(0, 10);
    expect(r.mul(i).im).toBe(6);
  });

  it('div — 复数除法', () => {
    // (4+2i)/(2+0i) = 2+1i
    const a = new Complex(4, 2);
    const b = new Complex(2, 0);
    const d = a.div(b);
    expect(d.re).toBeCloseTo(2, 10);
    expect(d.im).toBeCloseTo(1, 10);

    // (1+i)/(1+i) = 1+0i
    const c = new Complex(1, 1);
    const self = c.div(c);
    expect(self.re).toBeCloseTo(1, 10);
    expect(self.im).toBeCloseTo(0, 10);
  });

  it('div — 除以接近零返回零', () => {
    const a = new Complex(1, 1);
    const zero = new Complex(0, 0);
    const result = a.div(zero);
    expect(result.re).toBe(0);
    expect(result.im).toBe(0);
  });

  it('neg — 取反', () => {
    const a = new Complex(3, -4);
    const n = a.neg();
    expect(n.re).toBe(-3);
    expect(n.im).toBe(4);
  });

  it('magnitude — 求模', () => {
    expect(new Complex(3, 4).magnitude()).toBe(5);          // 3-4-5 三角形
    expect(new Complex(1, 0).magnitude()).toBe(1);
    expect(new Complex(0, 1).magnitude()).toBe(1);
    expect(new Complex(0, 0).magnitude()).toBe(0);
  });

  it('magnitudeDB — 分贝值', () => {
    // 幅值 1 → 0 dB
    expect(new Complex(1, 0).magnitudeDB()).toBeCloseTo(0, 10);
    // 幅值 10 → 20 dB
    expect(new Complex(10, 0).magnitudeDB()).toBeCloseTo(20, 10);
    // 幅值 0.1 → -20 dB
    expect(new Complex(0.1, 0).magnitudeDB()).toBeCloseTo(-20, 10);
    // 幅值 0 → -200 dB
    expect(new Complex(0, 0).magnitudeDB()).toBe(-200);
  });

  it('phase — 求相位（弧度）', () => {
    expect(new Complex(1, 0).phase()).toBe(0);               // 0°
    expect(new Complex(0, 1).phase()).toBeCloseTo(Math.PI / 2, 10);  // 90°
    expect(new Complex(-1, 0).phase()).toBeCloseTo(Math.PI, 10);     // 180°
    expect(new Complex(0, -1).phase()).toBeCloseTo(-Math.PI / 2, 10); // -90°
  });

  it('phaseDeg — 求相位（度）', () => {
    expect(new Complex(1, 0).phaseDeg()).toBe(0);
    expect(new Complex(0, 1).phaseDeg()).toBeCloseTo(90, 10);
    expect(new Complex(-1, 0).phaseDeg()).toBeCloseTo(180, 10);
    expect(new Complex(0, -1).phaseDeg()).toBeCloseTo(-90, 10);
  });

  it('conj — 共轭', () => {
    const c = new Complex(3, 4).conj();
    expect(c.re).toBe(3);
    expect(c.im).toBe(-4);
  });

  it('isZero — 零值判断', () => {
    expect(new Complex(0, 0).isZero()).toBe(true);
    expect(new Complex(1e-16, 0).isZero()).toBe(true);     // 极小数
    expect(new Complex(1, 0).isZero()).toBe(false);
    expect(new Complex(0, 1e-14).isZero()).toBe(false);     // 1e-14 > 1e-15 阈值
    expect(new Complex(0, 1e-16).isZero()).toBe(true);      // 1e-16 < 1e-15
  });

  it('toString', () => {
    expect(new Complex(1.23456, 0).toString()).toBe('1.23456');
    expect(new Complex(0, 5.678).toString()).toContain('5.678');
    expect(new Complex(1, 1).toString()).toContain('1.00000+');
  });
});

describe('complexGaussianSolve — 复数高斯消元', () => {
  it('空矩阵返回空解', () => {
    expect(complexGaussianSolve([], [])).toEqual([]);
  });

  it('1×1 矩阵', () => {
    const A = [[new Complex(2, 0)]];
    const b = [new Complex(6, 0)];
    const x = complexGaussianSolve(A, b);
    expect(x[0].re).toBeCloseTo(3, 10);
    expect(x[0].im).toBeCloseTo(0, 10);
  });

  it('1×1 零矩阵', () => {
    const A = [[Complex.zero()]];
    const b = [new Complex(5, 0)];
    const x = complexGaussianSolve(A, b);
    expect(x[0].re).toBe(0);
    expect(x[0].im).toBe(0);
  });

  it('2×2 实矩阵 — 电阻分压器', () => {
    // 方程组：
    // (1+0j)V1 + (0+0j)V2 = 5+0j   [V1 = 5V 电压源]
    // (1/1000+0j)V1 + (-2/1000+0j)V2 = 0+0j   [KCL 中间节点]
    const G1 = 1 / 1000;  // 0.001 S
    const A = [
      [new Complex(1, 0), new Complex(0, 0)],
      [new Complex(G1, 0), new Complex(-2 * G1, 0)],
    ];
    const b = [
      new Complex(5, 0),
      new Complex(0, 0),
    ];
    const x = complexGaussianSolve(A, b);
    // V1 = 5V, V2 = 2.5V
    expect(x[0].re).toBeCloseTo(5, 6);
    expect(x[1].re).toBeCloseTo(2.5, 6);
  });

  it('2×2 复数矩阵', () => {
    // (2+j)V1 + (0+0j)V2 = 3+0j
    // (0+0j)V1 + (2-j)V2 = 3+0j
    const A = [
      [new Complex(2, 1), Complex.zero()],
      [Complex.zero(), new Complex(2, -1)],
    ];
    const b = [new Complex(3, 0), new Complex(3, 0)];
    const x = complexGaussianSolve(A, b);

    // V1 = 3/(2+j) = 3(2-j)/5 = 1.2 - 0.6j
    expect(x[0].re).toBeCloseTo(1.2, 6);
    expect(x[0].im).toBeCloseTo(-0.6, 6);
    // V2 = 3/(2-j) = 3(2+j)/5 = 1.2 + 0.6j
    expect(x[1].re).toBeCloseTo(1.2, 6);
    expect(x[1].im).toBeCloseTo(0.6, 6);
  });

  it('3×3 矩阵 — 多节点电路', () => {
    // 构建典型 MNA 矩阵: 2 个电压节点 + 1 个接地节点
    // 节点1: 接电压源正极 (= 10V)
    // 节点2: R1(1kΩ) 到节点1, R2(2kΩ) 到地
    // G1=0.001, G2=0.0005
    const G1 = 1 / 1000;
    const G2 = 1 / 2000;
    const A = [
      [new Complex(1, 0), Complex.zero(), Complex.zero()],                                 // V1 = 10
      [new Complex(-G1, 0), new Complex(G1 + G2, 0), Complex.zero()],                      // KCL 节点2
      [Complex.zero(), Complex.zero(), new Complex(1, 0)],                                  // 接地 = 0
    ];
    const b = [
      new Complex(10, 0),
      new Complex(0, 0),
      new Complex(0, 0),
    ];
    const x = complexGaussianSolve(A, b);
    // V1 = 10V, V2 = 10*G1/(G1+G2) = 10*1/1.5 = 6.666...V, Vgnd = 0V
    expect(x[0].re).toBeCloseTo(10, 6);
    expect(x[1].re).toBeCloseTo(10 * G1 / (G1 + G2), 6);  // ≈ 6.6667
    expect(x[2].re).toBeCloseTo(0, 6);
  });
});
