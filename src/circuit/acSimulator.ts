/**
 * AC 小信号分析引擎
 *
 * 提供：
 * 1. simulateAC   — 频域扫频分析（Bode 图数据）
 * 2. simulateTransient — 时域瞬态分析（梯形积分法）
 *
 * 与 simulator.ts 的 DC 仿真共享相同的并查集拓扑构建逻辑，
 * 但使用复数导纳矩阵进行频域求解。
 */

import { CircuitDiagram, SimulationResult } from '../types';
import { Complex, complexGaussianSolve } from './complex';

// ============================================================
// 安全数值提取
// ============================================================

function safeNum(val: unknown, fallback: number): number {
  const n = Number(val);
  return isFinite(n) ? n : fallback;
}

// ============================================================
// 内部数据结构
// ============================================================

interface NetNode {
  id: string;
  portKeys: string[];
}

interface ACBranch {
  componentId: string;
  componentType: string;
  /** 子分支类型 */
  branchType: string;
  fromNetId: string;
  toNetId: string;
  /** 元件主值（电阻Ω / 电容F / 电感H / 电压V / 电流A） */
  value: number;
  /** 电压源交流幅值 */
  acAmplitude: number;
  /** 电压源频率 Hz */
  acFrequency: number;
  /** 电压源初始相位 rad */
  acPhase: number;
  /** LED/二极管正向压降 */
  forwardVoltage: number;
  /** 电导（用于 AC 矩阵和瞬态） */
  conductance?: number;
  // ====== 受控源 / MOSFET / 继电器 ======
  controlFromNetId?: string;
  controlToNetId?: string;
  gain?: number;
  senseConductance?: number;
  vth?: number;
  kp?: number;
}

// ============================================================
// 拓扑构建（复用 DC 仿真的并查集方法）
// ============================================================

function buildNetworkTopology(diagram: CircuitDiagram): {
  netNodes: NetNode[];
  branches: ACBranch[];
  groundNetId: string;
} {
  const portToNet = new Map<string, string>();
  const netMap = new Map<string, NetNode>();
  let groundNetId = '';

  // 接地组件 → 创建 GND 网
  diagram.components.forEach(comp => {
    if (comp.type === 'ground') {
      const netId = `net_gnd_${comp.id}`;
      groundNetId = netId;
      netMap.set(netId, { id: netId, portKeys: [] });
      comp.ports.forEach(p => {
        const key = `${comp.id}:${p.id}`;
        portToNet.set(key, netId);
        netMap.get(netId)!.portKeys.push(key);
      });
    }
  });

  // 其他组件端口创建独立网
  diagram.components.forEach(comp => {
    if (comp.type === 'ground') return;
    comp.ports.forEach(port => {
      const key = `${comp.id}:${port.id}`;
      if (!portToNet.has(key)) {
        const netId = `net_${comp.id}_${port.id}`;
        netMap.set(netId, { id: netId, portKeys: [key] });
        portToNet.set(key, netId);
      }
    });
  });

  // 通过导线合并网（并查集）
  diagram.wires.forEach(wire => {
    const srcKey = `${wire.sourceComponentId}:${wire.sourcePortId}`;
    const tgtKey = `${wire.targetComponentId}:${wire.targetPortId}`;
    const srcNet = portToNet.get(srcKey);
    const tgtNet = portToNet.get(tgtKey);

    if (srcNet && tgtNet && srcNet !== tgtNet) {
      const targetNode = netMap.get(tgtNet)!;
      targetNode.portKeys.forEach(pk => portToNet.set(pk, srcNet));
      const srcNode = netMap.get(srcNet)!;
      srcNode.portKeys.push(...targetNode.portKeys);
      netMap.delete(tgtNet);
    } else if (srcNet && !tgtNet) {
      portToNet.set(tgtKey, srcNet);
      netMap.get(srcNet)!.portKeys.push(tgtKey);
    } else if (!srcNet && tgtNet) {
      portToNet.set(srcKey, tgtNet);
      netMap.get(tgtNet)!.portKeys.push(srcKey);
    }
  });

  const netNodes = Array.from(netMap.values());

  // 构建支路列表
  const branches: ACBranch[] = [];

  diagram.components.forEach(comp => {
    if (comp.type === 'ground' || comp.type === 'wire') return;
    const ports = comp.ports;
    const props = comp.properties;

    const netOf = (portId: string): string => {
      const key = `${comp.id}:${portId}`;
      return portToNet.get(key) ?? `unk_${key}`;
    };
    const portNets = ports.map(p => netOf(p.id));

    const mkBranch = (
      fromNetId: string,
      toNetId: string,
      branchType: string,
      overrides?: Partial<ACBranch>
    ): ACBranch => ({
      componentId: comp.id,
      componentType: comp.type,
      branchType,
      fromNetId,
      toNetId,
      value: 0,
      acAmplitude: 0,
      acFrequency: 0,
      acPhase: 0,
      forwardVoltage: 0,
      conductance: 0,
      ...overrides,
    });

    switch (comp.type) {
      case 'resistor':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', {
          value: Math.max(safeNum(props.resistance, 1000), 1e-9),
          conductance: 1 / Math.max(safeNum(props.resistance, 1000), 1e-9),
        }));
        break;
      case 'capacitor':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { value: safeNum(props.capacitance, 1e-6) }));
        break;
      case 'inductor':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { value: safeNum(props.inductance, 1e-3) }));
        break;
      case 'voltage_source':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', {
          value: safeNum(props.voltage, 5),
          conductance: 1e-9,
          acFrequency: safeNum(props.frequency, 0),
          acAmplitude: safeNum((props as Record<string, unknown>).acAmplitude, safeNum(props.voltage, 5)),
          acPhase: safeNum((props as Record<string, unknown>).acPhase, 0),
        }));
        break;
      case 'current_source':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', {
          value: safeNum(props.current, 0.001),
          acFrequency: safeNum(props.frequency, 0),
          acAmplitude: safeNum((props as Record<string, unknown>).acAmplitude, safeNum(props.current, 0.001)),
          acPhase: safeNum((props as Record<string, unknown>).acPhase, 0),
        }));
        break;
      case 'led':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { forwardVoltage: safeNum(props.voltage, 2) }));
        break;
      case 'diode':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { forwardVoltage: safeNum(props.voltage, 0.7) }));
        break;
      case 'voltmeter':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { value: 1e14 }));
        break;
      case 'ammeter':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { value: 1e-6 }));
        break;
      case 'switch':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', {
          value: 1000,
          conductance: props.is_closed ? 1e9 : 1e-12,
        }));
        break;

      // ====== 多端口元件（与 DC simulator.ts 对称） ======
      case 'transformer': {
        const n = safeNum(props.turns_ratio, 2);
        branches.push(mkBranch(portNets[0], portNets[1], 'primary', { value: n, conductance: 10 }));
        branches.push(mkBranch(portNets[2], portNets[3], 'secondary', {
          value: n, conductance: 1e9,
          gain: 1 / n,
          controlFromNetId: portNets[0], controlToNetId: portNets[1],
        }));
        break;
      }
      case 'vcvs': {
        const gain = safeNum(props.gain, 10);
        branches.push(mkBranch(portNets[0], portNets[1], 'control', { value: gain, conductance: 1e-12 }));
        branches.push(mkBranch(portNets[2], portNets[3], 'output', {
          value: gain, conductance: 1e9, gain,
          controlFromNetId: portNets[0], controlToNetId: portNets[1],
        }));
        break;
      }
      case 'ccvs': {
        const gain = safeNum(props.gain, 100);
        const gSense = 1e6;
        branches.push(mkBranch(portNets[0], portNets[1], 'control', { value: gain, conductance: gSense }));
        branches.push(mkBranch(portNets[2], portNets[3], 'output', {
          value: gain, conductance: 1e9, gain, senseConductance: gSense,
          controlFromNetId: portNets[0], controlToNetId: portNets[1],
        }));
        break;
      }
      case 'vccs': {
        const gain = safeNum(props.gain, 0.01);
        branches.push(mkBranch(portNets[0], portNets[1], 'control', { value: gain, conductance: 1e-12 }));
        branches.push(mkBranch(portNets[2], portNets[3], 'output', {
          value: gain, conductance: 1e-12, gain,
          controlFromNetId: portNets[0], controlToNetId: portNets[1],
        }));
        break;
      }
      case 'cccs': {
        const gain = safeNum(props.gain, 10);
        const gSense = 1e6;
        branches.push(mkBranch(portNets[0], portNets[1], 'control', { value: gain, conductance: gSense }));
        branches.push(mkBranch(portNets[2], portNets[3], 'output', {
          value: gain, conductance: 1e-12, gain, senseConductance: gSense,
          controlFromNetId: portNets[0], controlToNetId: portNets[1],
        }));
        break;
      }
      case 'nmos': {
        const vth = safeNum(props.vth, 1);
        const kp = safeNum(props.kp, 0.001);
        branches.push(mkBranch(portNets[0], portNets[2], 'gate', { value: 0, conductance: 1e-12, vth, kp }));
        branches.push(mkBranch(portNets[1], portNets[2], 'channel', {
          value: 0, conductance: 1e-12, vth, kp,
          controlFromNetId: portNets[0], controlToNetId: portNets[2],
        }));
        break;
      }
      case 'pmos': {
        const vth = safeNum(props.vth, -1);
        const kp = safeNum(props.kp, 0.001);
        branches.push(mkBranch(portNets[0], portNets[2], 'gate', { value: 0, conductance: 1e-12, vth, kp }));
        branches.push(mkBranch(portNets[1], portNets[2], 'channel', {
          value: 0, conductance: 1e-12, vth, kp,
          controlFromNetId: portNets[0], controlToNetId: portNets[2],
        }));
        break;
      }
      case 'relay': {
        const coilV = safeNum(props.coil_voltage, 5);
        const isClosed = props.is_closed === true;
        branches.push(mkBranch(portNets[0], portNets[1], 'coil', { value: coilV, conductance: 0.01 }));
        branches.push(mkBranch(portNets[2], portNets[3], 'contact', {
          value: coilV, conductance: isClosed ? 1e9 : 1e-12,
          controlFromNetId: portNets[0], controlToNetId: portNets[1],
        }));
        break;
      }
      default:
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { value: 1000, conductance: 1/1000 }));
    }
  });

  return { netNodes, branches, groundNetId };
}

// ============================================================
// 电路验证
// ============================================================

function validateCircuit(diagram: CircuitDiagram): { valid: boolean; message?: string } {
  if (diagram.components.length === 0) return { valid: false, message: '电路为空，请先添加元器件' };
  const sourceTypes = new Set(['voltage_source', 'current_source', 'vcvs', 'ccvs', 'vccs', 'cccs']);
  if (!diagram.components.some(c => sourceTypes.has(c.type))) {
    return { valid: false, message: '电路缺少激励源（电压源/电流源/受控源）' };
  }
  if (!diagram.components.some(c => c.type === 'ground')) {
    return { valid: false, message: '电路缺少接地节点（GND）' };
  }
  return { valid: true };
}

// ============================================================
// 构建复数导纳矩阵 Y(ω) 并求解
// ============================================================

interface ACFrequencyPoint {
  frequency: number;
  magnitude: number;  // dB
  phase: number;      // 度
  /** 所有节点电压（复数），用于后续提取 */
  nodeVoltages: Map<string, Complex>;
}

/**
 * 在指定角频率 omega 下构建复数导纳矩阵并求解
 * 返回每个非地节点的复数电压
 */
function solveACAtOmega(
  netNodes: NetNode[],
  branches: ACBranch[],
  groundNetId: string,
  omega: number
): Map<string, Complex> {
  const nonGroundNodes = netNodes.filter(n => n.id !== groundNetId);
  if (nonGroundNodes.length === 0) return new Map();

  const N = nonGroundNodes.length;
  const nodeIndex = new Map<string, number>();
  nonGroundNodes.forEach((n, i) => nodeIndex.set(n.id, i));

  // 构建复数导纳矩阵 Y 和电流向量 I
  const Y: Complex[][] = Array.from({ length: N }, () =>
    new Array(N).fill(null).map(() => Complex.zero())
  );
  const I: Complex[] = new Array(N).fill(null).map(() => Complex.zero());

  // 大电导（用于电压源/受控源 Norton 等效）
  const BIG_G = 1e9;
  const TINY_G = 1e-12;

  branches.forEach(br => {
    const fi = nodeIndex.get(br.fromNetId);
    const ti = nodeIndex.get(br.toNetId);
    const isFromGround = br.fromNetId === groundNetId;
    const isToGround = br.toNetId === groundNetId;

    // 辅助：复数导纳填入（定义在 forEach 内部，正确捕获本轮的 fi/ti/isFromGround/isToGround）
    const stampY = (g: Complex) => {
      if (fi !== undefined && ti !== undefined) {
        Y[fi][fi] = Y[fi][fi].add(g);
        Y[ti][ti] = Y[ti][ti].add(g);
        Y[fi][ti] = Y[fi][ti].sub(g);
        Y[ti][fi] = Y[ti][fi].sub(g);
      } else if (fi !== undefined && isToGround) {
        Y[fi][fi] = Y[fi][fi].add(g);
      } else if (isFromGround && ti !== undefined) {
        Y[ti][ti] = Y[ti][ti].add(g);
      }
    };

    // 辅助：受控电流注入 (injects +coeff * (V_c+ - V_c-) into from node)
    const stampCtrl = (coeff: number) => {
      if (!br.controlFromNetId || !br.controlToNetId) return;
      const ci = nodeIndex.get(br.controlFromNetId);
      const cj = nodeIndex.get(br.controlToNetId);
      const c = Complex.real(coeff);
      // 注入到 from：+coeff * (V_ci - V_cj)
      if (fi !== undefined && ci !== undefined) Y[fi][ci] = Y[fi][ci].add(c);
      if (fi !== undefined && cj !== undefined) Y[fi][cj] = Y[fi][cj].sub(c);
      // 从 to 抽出：-coeff * (V_ci - V_cj)
      if (ti !== undefined && ci !== undefined) Y[ti][ci] = Y[ti][ci].sub(c);
      if (ti !== undefined && cj !== undefined) Y[ti][cj] = Y[ti][cj].add(c);
    };

    // 辅助：固定电流注入
    const stampI = (i: Complex) => {
      if (fi !== undefined) I[fi] = I[fi].add(i);
      if (ti !== undefined) I[ti] = I[ti].sub(i);
    };

    switch (br.componentType) {
      case 'resistor': {
        stampY(Complex.real(br.conductance ?? (1 / br.value)));
        break;
      }
      case 'capacitor': {
        // Yc = jωC
        stampY(Complex.imag(omega * br.value));
        break;
      }
      case 'inductor': {
        if (omega > 0) {
          stampY(Complex.imag(-1 / (omega * br.value)));
        } else {
          stampY(Complex.real(BIG_G));
        }
        break;
      }
      case 'voltage_source': {
        const g = Complex.real(BIG_G);
        stampY(g);
        const vSource = Complex.real(br.value).add(Complex.fromPolar(br.acAmplitude, br.acPhase));
        stampI(vSource.mul(Complex.real(BIG_G)));
        break;
      }
      case 'current_source': {
        const iSource = Complex.real(br.value).add(Complex.fromPolar(br.acAmplitude, br.acPhase));
        if (fi !== undefined) I[fi] = I[fi].sub(iSource);
        if (ti !== undefined) I[ti] = I[ti].add(iSource);
        stampY(Complex.real(TINY_G));
        break;
      }
      case 'led':
      case 'diode': {
        const gd = Complex.real(br.componentType === 'led' ? 0.01 : 0.02);
        stampY(gd);
        const vf = br.forwardVoltage;
        if (vf > 0) {
          const iVf = Complex.real(vf * (br.componentType === 'led' ? 0.01 : 0.02));
          if (fi !== undefined) I[fi] = I[fi].add(iVf);
          if (ti !== undefined) I[ti] = I[ti].sub(iVf);
        }
        break;
      }
      case 'voltmeter': {
        stampY(Complex.real(TINY_G));
        break;
      }
      case 'ammeter': {
        stampY(Complex.real(BIG_G));
        break;
      }
      case 'switch': {
        stampY(Complex.real(br.conductance ?? TINY_G));
        break;
      }
      // ====== 多端口元件 ======
      case 'transformer': {
        if (br.branchType === 'primary') {
          stampY(Complex.real(br.conductance ?? 10));
        } else if (br.branchType === 'secondary') {
          stampY(Complex.real(BIG_G));
          const coeff = (br.gain ?? 1) * BIG_G; // (1/n) * BIG_G
          stampCtrl(coeff);
        }
        break;
      }
      case 'vcvs': {
        if (br.branchType === 'control') {
          stampY(Complex.real(TINY_G));
        } else {
          stampY(Complex.real(BIG_G));
          const coeff = (br.gain ?? 1) * BIG_G;
          stampCtrl(coeff);
        }
        break;
      }
      case 'ccvs': {
        if (br.branchType === 'control') {
          stampY(Complex.real(br.conductance ?? 1e6));
        } else {
          stampY(Complex.real(BIG_G));
          const effGain = (br.gain ?? 1) * (br.senseConductance ?? 1) * BIG_G;
          stampCtrl(effGain);
        }
        break;
      }
      case 'vccs': {
        if (br.branchType === 'control') {
          stampY(Complex.real(TINY_G));
        } else {
          stampY(Complex.real(TINY_G));
          const coeff = br.gain ?? 1;
          stampCtrl(coeff);
        }
        break;
      }
      case 'cccs': {
        if (br.branchType === 'control') {
          stampY(Complex.real(br.conductance ?? 1e6));
        } else {
          stampY(Complex.real(TINY_G));
          const effGain = (br.gain ?? 1) * (br.senseConductance ?? 1);
          stampCtrl(effGain);
        }
        break;
      }
      case 'nmos':
      case 'pmos': {
        if (br.branchType === 'gate') {
          stampY(Complex.real(TINY_G));
        } else if (br.branchType === 'channel') {
          // AC: MOSFET 线性化在 DC 工作点，这里简化为固定电流源
          stampY(Complex.real(TINY_G));
          stampI(Complex.real(br.value));
        }
        break;
      }
      case 'relay': {
        stampY(Complex.real(br.conductance ?? TINY_G));
        break;
      }
      default: {
        const g = Complex.real(br.conductance ?? (1 / 1000));
        stampY(g);
      }
    }
  });

  // 求解 Y * V = I
  const V = complexGaussianSolve(Y, I);

  // 填回结果
  const voltageMap = new Map<string, Complex>();
  voltageMap.set(groundNetId, Complex.zero());
  nonGroundNodes.forEach((n, i) => {
    voltageMap.set(n.id, V[i] ?? Complex.zero());
  });

  return voltageMap;
}

/**
 * 向导纳矩阵中填入一个支路的导纳
 * 遵循 KCL：对角线 +s，非对角线 -s
 */
function stampAdmittance(
  Y: Complex[][],
  fi: number | undefined,
  ti: number | undefined,
  isFromGround: boolean,
  isToGround: boolean,
  g: Complex
): void {
  if (fi !== undefined && ti !== undefined) {
    Y[fi][fi] = Y[fi][fi].add(g);
    Y[ti][ti] = Y[ti][ti].add(g);
    Y[fi][ti] = Y[fi][ti].sub(g);
    Y[ti][fi] = Y[ti][fi].sub(g);
  } else if (fi !== undefined && isToGround) {
    Y[fi][fi] = Y[fi][fi].add(g);
  } else if (isFromGround && ti !== undefined) {
    Y[ti][ti] = Y[ti][ti].add(g);
  }
}

// ============================================================
// 识别输入/输出节点
// ============================================================

function identifyInputOutputNodes(
  branches: ACBranch[],
  netNodes: NetNode[],
  groundNetId: string
): { vinNetId: string | null; voutNetId: string | null } {
  let vinNetId: string | null = null;
  let voutNetId: string | null = null;

  // Vin = 电压源的正极节点（非地端）
  for (const br of branches) {
    if (br.componentType === 'voltage_source') {
      if (br.fromNetId !== groundNetId) {
        vinNetId = br.fromNetId;
      } else if (br.toNetId !== groundNetId) {
        vinNetId = br.toNetId;
      }
      if (vinNetId) break;
    }
  }

  // Vout = 第一个非电源、非地、非电压表/电流表的节点
  const sourceNetIds = new Set<string>();
  for (const br of branches) {
    if (br.componentType === 'voltage_source' || br.componentType === 'current_source') {
      sourceNetIds.add(br.fromNetId);
      sourceNetIds.add(br.toNetId);
    }
  }

  for (const node of netNodes) {
    if (node.id === groundNetId) continue;
    if (node.id === vinNetId) continue;
    if (sourceNetIds.has(node.id)) continue;
    voutNetId = node.id;
    break;
  }

  // 如果找不到输出节点，使用除 Vin 和地之外的第一个节点
  if (!voutNetId) {
    for (const node of netNodes) {
      if (node.id === groundNetId) continue;
      if (node.id === vinNetId) continue;
      voutNetId = node.id;
      break;
    }
  }

  return { vinNetId, voutNetId };
}

// ============================================================
// AC 扫频分析主函数
// ============================================================

/**
 * AC 小信号扫频分析
 *
 * @param diagram   电路图
 * @param startFreq 起始频率 (Hz)
 * @param endFreq   终止频率 (Hz)
 * @param numPoints 扫频点数（对数分布）
 * @returns SimulationResult，acData 字段包含频率/幅值/相位数据
 */
export function simulateAC(
  diagram: CircuitDiagram,
  startFreq: number,
  endFreq: number,
  numPoints: number = 100
): SimulationResult {
  const startTime = Date.now();

  try {
    const validation = validateCircuit(diagram);
    if (!validation.valid) {
      return makeErrorResult(validation.message!, startTime);
    }

    const { netNodes, branches, groundNetId } = buildNetworkTopology(diagram);

    // 识别输入/输出节点
    const { vinNetId, voutNetId } = identifyInputOutputNodes(branches, netNodes, groundNetId);
    if (!vinNetId || !voutNetId) {
      return makeErrorResult('无法识别输入/输出节点，请检查电路连接', startTime);
    }

    // 对数扫频：从 startFreq 到 endFreq
    const logStart = Math.log10(Math.max(startFreq, 1e-3));
    const logEnd = Math.log10(Math.max(endFreq, 1e-3));
    const acData: Array<{ frequency: number; magnitude: number; phase: number }> = [];

    // 保存参考频率点（用于 DC 仿真结果）
    let dcNodeVoltages: Map<string, number> | null = null;

    for (let i = 0; i < numPoints; i++) {
      const logF = numPoints === 1
        ? logStart
        : logStart + (logEnd - logStart) * i / (numPoints - 1);
      const freq = Math.pow(10, logF);
      const omega = 2 * Math.PI * freq;

      // 在当前频率点求解
      const nodeVoltages = solveACAtOmega(netNodes, branches, groundNetId, omega);

      // 计算传递函数 H(f) = Vout / Vin
      const vIn = nodeVoltages.get(vinNetId) ?? Complex.zero();
      const vOut = nodeVoltages.get(voutNetId) ?? Complex.zero();

      // 保存第一个频率点的节点电压作为 DC 近似
      if (i === 0) {
        dcNodeVoltages = new Map();
        nodeVoltages.forEach((v, k) => dcNodeVoltages!.set(k, v.magnitude()));
        dcNodeVoltages.set(groundNetId, 0);
      }

      // 计算幅值和相位
      let magDB = -200;
      let phaseDeg = 0;
      if (!vIn.isZero()) {
        const H = vOut.div(vIn);
        magDB = H.magnitudeDB();
        phaseDeg = H.phaseDeg();
      }

      acData.push({
        frequency: freq,
        magnitude: magDB,
        phase: phaseDeg,
      });
    }

    // 构建结果
    const nonGroundNodes = netNodes.filter(n => n.id !== groundNetId);
    const nodes = nonGroundNodes.map(n => ({
      id: n.id,
      voltage: dcNodeVoltages?.get(n.id) ?? 0,
    }));

    // 简化的支路结果（基于 DC 近似）
    const simBranches = branches.map(br => {
      const vFrom = dcNodeVoltages?.get(br.fromNetId) ?? 0;
      const vTo = dcNodeVoltages?.get(br.toNetId) ?? 0;
      const vDiff = Math.abs(vFrom - vTo);
      return {
        id: br.componentId,
        current: 0,
        power: 0,
      };
    });

    return {
      success: true,
      nodes,
      branches: simBranches,
      waveforms: [],
      totalPower: 0,
      simulationTime: Date.now() - startTime,
      acData,
    };
  } catch (err) {
    return makeErrorResult(
      err instanceof Error ? err.message : 'AC 仿真计算错误',
      startTime
    );
  }
}

// ============================================================
// 瞬态分析引擎
// ============================================================

interface TransientState {
  /** 节点电压（实数） */
  nodeVoltages: Map<string, number>;
  /** 电感电流（componentId → 电流） */
  inductorCurrents: Map<string, number>;
  /** 电容电压（componentId → 电压） */
  capacitorVoltages: Map<string, number>;
}

/**
 * 瞬态分析（梯形积分法）
 *
 * 电容: i_C = C * dv/dt → 梯形法:
 *   v(t+dt) = v(t) + dt/(2C) * (i(t) + i(t+dt))
 *
 * 电感: v_L = L * di/dt → 梯形法:
 *   i(t+dt) = i(t) + dt/(2L) * (v(t) + v(t+dt))
 *
 * 电压源支持正弦信号:
 *   V(t) = Vdc + Vac * sin(2π*f*t + φ)
 *
 * @param diagram  电路图
 * @param duration 仿真时长 (秒)
 * @param timeStep 时间步长 (秒)
 * @returns SimulationResult，transientData 字段包含时域波形
 */
export function simulateTransient(
  diagram: CircuitDiagram,
  duration: number,
  timeStep: number
): SimulationResult {
  const startTime = Date.now();

  try {
    const validation = validateCircuit(diagram);
    if (!validation.valid) {
      return makeErrorResult(validation.message!, startTime);
    }

    const { netNodes, branches, groundNetId } = buildNetworkTopology(diagram);
    const nonGroundNodes = netNodes.filter(n => n.id !== groundNetId);
    const N = nonGroundNodes.length;

    if (N === 0) {
      return makeErrorResult('无有效节点', startTime);
    }

    const nodeIndex = new Map<string, number>();
    nonGroundNodes.forEach((n, i) => nodeIndex.set(n.id, i));

    // 初始化状态
    const state: TransientState = {
      nodeVoltages: new Map([[groundNetId, 0]]),
      inductorCurrents: new Map(),
      capacitorVoltages: new Map(),
    };

    // 先做一次 DC 分析获取初始状态
    const dcResult = solveTransientDC(nonGroundNodes, branches, groundNetId);
    dcResult.forEach((v, id) => state.nodeVoltages.set(id, v));

    // 初始化电感电流和电容电压
    branches.forEach(br => {
      const vFrom = state.nodeVoltages.get(br.fromNetId) ?? 0;
      const vTo = state.nodeVoltages.get(br.toNetId) ?? 0;
      if (br.componentType === 'inductor') {
        // 电感 DC 短路，电流 = vDiff / R_internal
        state.inductorCurrents.set(br.componentId, 0);
      } else if (br.componentType === 'capacitor') {
        // 电容 DC 开路，电压 = vDiff
        state.capacitorVoltages.set(br.componentId, vFrom - vTo);
      }
    });

    // 瞬态数据存储
    const transientData: Array<{
      time: number;
      nodes: Record<string, number>;
      branches: Record<string, number>;
    }> = [];

    const numSteps = Math.ceil(duration / timeStep);

    for (let step = 0; step <= numSteps; step++) {
      const t = step * timeStep;

      // 构建修改后的 MNA 矩阵（梯形积分等效模型）
      const G: number[][] = Array.from({ length: N }, () => new Array(N).fill(0));
      const I: number[] = new Array(N).fill(0);

      branches.forEach(br => {
        const fi = nodeIndex.get(br.fromNetId);
        const ti = nodeIndex.get(br.toNetId);
        const isFromGround = br.fromNetId === groundNetId;
        const isToGround = br.toNetId === groundNetId;

        // 局部辅助
        const stampG = (g: number) => {
          stampRealAdmittance(G, fi, ti, isFromGround, isToGround, g);
        };
        const stampCtrlReal = (coeff: number) => {
          if (!br.controlFromNetId || !br.controlToNetId) return;
          const ci = nodeIndex.get(br.controlFromNetId);
          const cj = nodeIndex.get(br.controlToNetId);
          if (fi !== undefined && ci !== undefined) G[fi][ci] += coeff;
          if (fi !== undefined && cj !== undefined) G[fi][cj] -= coeff;
          if (ti !== undefined && ci !== undefined) G[ti][ci] -= coeff;
          if (ti !== undefined && cj !== undefined) G[ti][cj] += coeff;
        };
        const stampISource = (iVal: number) => {
          if (fi !== undefined) I[fi] += iVal;
          if (ti !== undefined) I[ti] -= iVal;
        };

        switch (br.componentType) {
          case 'resistor': {
            stampG(br.conductance ?? (1 / br.value));
            break;
          }
          case 'capacitor': {
            const C = br.value;
            const gEq = (2 * C) / timeStep;
            stampG(gEq);
            const vCap = state.capacitorVoltages.get(br.componentId) ?? 0;
            if (fi !== undefined) I[fi] += gEq * vCap;
            if (ti !== undefined) I[ti] -= gEq * vCap;
            break;
          }
          case 'inductor': {
            const L = br.value;
            const gEq = timeStep / (2 * L);
            stampG(gEq);
            const iL = state.inductorCurrents.get(br.componentId) ?? 0;
            const pvFrom = state.nodeVoltages.get(br.fromNetId) ?? 0;
            const pvTo = state.nodeVoltages.get(br.toNetId) ?? 0;
            const iHist = iL + gEq * (pvFrom - pvTo);
            if (fi !== undefined) I[fi] += iHist;
            if (ti !== undefined) I[ti] -= iHist;
            break;
          }
          case 'voltage_source': {
            const vdc = br.value;
            const vac = br.acAmplitude;
            const freq = br.acFrequency;
            const phase = br.acPhase;
            let vSource = vdc;
            if (freq > 0) vSource += vac * Math.sin(2 * Math.PI * freq * t + phase);
            const gBig = 1e9;
            stampG(gBig);
            stampISource(vSource * gBig);
            break;
          }
          case 'current_source': {
            const idc = br.value;
            const iac = br.acAmplitude;
            const freq = br.acFrequency;
            const phase = br.acPhase;
            let iSource = idc;
            if (freq > 0) iSource += iac * Math.sin(2 * Math.PI * freq * t + phase);
            if (fi !== undefined) I[fi] -= iSource;
            if (ti !== undefined) I[ti] += iSource;
            stampG(1e-9);
            break;
          }
          case 'led':
          case 'diode': {
            const gd = br.componentType === 'led' ? 0.01 : 0.02;
            stampG(gd);
            const vf = br.forwardVoltage;
            if (vf > 0) {
              if (fi !== undefined) I[fi] += vf * gd;
              if (ti !== undefined) I[ti] -= vf * gd;
            }
            break;
          }
          case 'voltmeter': stampG(1e-14); break;
          case 'ammeter': stampG(1e14); break;
          case 'switch': stampG(br.conductance ?? 1e-12); break;
          // ====== 多端口元件 ======
          case 'transformer': {
            if (br.branchType === 'primary') stampG(br.conductance ?? 10);
            else {
              stampG(1e9);
              const coeff = (br.gain ?? 1) * 1e9;
              stampCtrlReal(coeff);
            }
            break;
          }
          case 'vcvs': {
            if (br.branchType === 'control') stampG(1e-12);
            else { stampG(1e9); const coeff = (br.gain ?? 1) * 1e9; stampCtrlReal(coeff); }
            break;
          }
          case 'ccvs': {
            if (br.branchType === 'control') stampG(br.conductance ?? 1e6);
            else { stampG(1e9); const eff = (br.gain ?? 1) * (br.senseConductance ?? 1) * 1e9; stampCtrlReal(eff); }
            break;
          }
          case 'vccs': {
            if (br.branchType === 'control') stampG(1e-12);
            else { stampG(1e-12); const coeff = br.gain ?? 1; stampCtrlReal(coeff); }
            break;
          }
          case 'cccs': {
            if (br.branchType === 'control') stampG(br.conductance ?? 1e6);
            else { stampG(1e-12); const eff = (br.gain ?? 1) * (br.senseConductance ?? 1); stampCtrlReal(eff); }
            break;
          }
          case 'nmos':
          case 'pmos': {
            if (br.branchType === 'gate') stampG(1e-12);
            else { stampG(1e-12); stampISource(br.value); }
            break;
          }
          case 'relay': {
            stampG(br.conductance ?? 1e-12);
            break;
          }
          default: {
            stampG(br.conductance ?? (1 / 1000));
          }
        }
      });

      // 求解 G * V = I
      const V = realGaussianSolve(G, I);

      // 更新节点电压
      state.nodeVoltages.set(groundNetId, 0);
      nonGroundNodes.forEach((n, i) => {
        state.nodeVoltages.set(n.id, V[i] ?? 0);
      });

      // 更新电感电流和电容电压
      branches.forEach(br => {
        const vFrom = state.nodeVoltages.get(br.fromNetId) ?? 0;
        const vTo = state.nodeVoltages.get(br.toNetId) ?? 0;
        const vDiff = vFrom - vTo;

        if (br.componentType === 'inductor') {
          // i(t+dt) = i(t) + dt/(2L) * (v(t) + v(t+dt))
          const iL = state.inductorCurrents.get(br.componentId) ?? 0;
          const L = br.value;
          const prevVDiff = ((state.nodeVoltages.get(br.fromNetId) ?? 0) -
                            (state.nodeVoltages.get(br.toNetId) ?? 0));
          // 使用新电压计算
          const gEq = timeStep / (2 * L);
          const newIL = iL + gEq * (prevVDiff + vDiff); // 简化近似
          state.inductorCurrents.set(br.componentId, newIL);
        } else if (br.componentType === 'capacitor') {
          // v(t+dt) = v(t) + dt/(2C) * (i(t) + i(t+dt))
          // 更新电容两端电压
          state.capacitorVoltages.set(br.componentId, vDiff);
        }
      });

      // 记录当前时刻数据
      const nodeData: Record<string, number> = {};
      state.nodeVoltages.forEach((v, id) => { nodeData[id] = v; });

      const branchData: Record<string, number> = {};
      branches.forEach(br => {
        const vFrom = state.nodeVoltages.get(br.fromNetId) ?? 0;
        const vTo = state.nodeVoltages.get(br.toNetId) ?? 0;
        const vDiff = vFrom - vTo;
        let current = 0;

        switch (br.componentType) {
          case 'resistor':
            current = vDiff * (br.conductance ?? (1 / br.value));
            break;
          case 'capacitor':
            current = 0; // 瞬态中通过导纳模型隐式
            break;
          case 'inductor':
            current = state.inductorCurrents.get(br.componentId) ?? 0;
            break;
          case 'voltage_source':
            current = (br.value - vDiff) * 1e9;
            break;
          case 'current_source':
            current = br.value;
            if (br.acFrequency > 0) {
              current += br.acAmplitude * Math.sin(2 * Math.PI * br.acFrequency * t + br.acPhase);
            }
            break;
          case 'led':
          case 'diode': {
            const gd = br.componentType === 'led' ? 0.01 : 0.02;
            current = (vDiff - br.forwardVoltage) * gd;
            if (current < 0) current = 0;
            break;
          }
          case 'vcvs':
          case 'ccvs':
          case 'vccs':
          case 'cccs':
          case 'transformer':
            current = vDiff * (br.conductance ?? 1e-12);
            break;
          case 'nmos':
          case 'pmos':
            current = br.branchType === 'channel' ? br.value : vDiff * (br.conductance ?? 1e-12);
            break;
          case 'relay':
          case 'switch':
            current = vDiff * (br.conductance ?? 1e-12);
            break;
          default:
            current = vDiff * (br.conductance ?? (1 / 1000));
        }

        branchData[br.componentId] = current;
      });

      transientData.push({
        time: t,
        nodes: nodeData,
        branches: branchData,
      });
    }

    // 提取最终 DC 状态作为节点结果
    const nodes = nonGroundNodes.map(n => ({
      id: n.id,
      voltage: state.nodeVoltages.get(n.id) ?? 0,
    }));

    const simBranches = branches.map(br => ({
      id: br.componentId,
      current: transientData.length > 0
        ? transientData[transientData.length - 1].branches[br.componentId] ?? 0
        : 0,
      power: 0,
    }));

    return {
      success: true,
      nodes,
      branches: simBranches,
      waveforms: [],
      totalPower: 0,
      simulationTime: Date.now() - startTime,
      transientData,
    };
  } catch (err) {
    return makeErrorResult(
      err instanceof Error ? err.message : '瞬态仿真计算错误',
      startTime
    );
  }
}

// ============================================================
// 辅助：实数导纳填入
// ============================================================

function stampRealAdmittance(
  G: number[][],
  fi: number | undefined,
  ti: number | undefined,
  isFromGround: boolean,
  isToGround: boolean,
  g: number
): void {
  if (fi !== undefined && ti !== undefined) {
    G[fi][fi] += g;
    G[ti][ti] += g;
    G[fi][ti] -= g;
    G[ti][fi] -= g;
  } else if (fi !== undefined && isToGround) {
    G[fi][fi] += g;
  } else if (isFromGround && ti !== undefined) {
    G[ti][ti] += g;
  }
}

// ============================================================
// 辅助：实数高斯消解
// ============================================================

function realGaussianSolve(A: number[][], b: number[]): number[] {
  const n = A.length;
  if (n === 0) return [];
  if (n === 1) return [A[0][0] !== 0 ? b[0] / A[0][0] : 0];

  const aug = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(aug[row][col]) > Math.abs(aug[maxRow][col])) maxRow = row;
    }
    [aug[col], aug[maxRow]] = [aug[maxRow], aug[col]];

    if (Math.abs(aug[col][col]) < 1e-15) continue;

    for (let row = col + 1; row < n; row++) {
      const factor = aug[row][col] / aug[col][col];
      for (let j = col; j <= n; j++) {
        aug[row][j] -= factor * aug[col][j];
      }
    }
  }

  const x = new Array(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    if (Math.abs(aug[row][row]) < 1e-15) { x[row] = 0; continue; }
    let sum = aug[row][n];
    for (let col = row + 1; col < n; col++) {
      sum -= aug[row][col] * x[col];
    }
    x[row] = sum / aug[row][row];
  }

  return x;
}

// ============================================================
// 辅助：瞬态 DC 初始解
// ============================================================

function solveTransientDC(
  nonGroundNodes: NetNode[],
  branches: ACBranch[],
  groundNetId: string
): Map<string, number> {
  const N = nonGroundNodes.length;
  if (N === 0) return new Map();

  const nodeIndex = new Map<string, number>();
  nonGroundNodes.forEach((n, i) => nodeIndex.set(n.id, i));

  const G: number[][] = Array.from({ length: N }, () => new Array(N).fill(0));
  const I: number[] = new Array(N).fill(0);

  branches.forEach(br => {
    const fi = nodeIndex.get(br.fromNetId);
    const ti = nodeIndex.get(br.toNetId);
    const isFromGround = br.fromNetId === groundNetId;
    const isToGround = br.toNetId === groundNetId;

    const sG = (g: number) => stampRealAdmittance(G, fi, ti, isFromGround, isToGround, g);
    const sC = (coeff: number) => {
      if (!br.controlFromNetId || !br.controlToNetId) return;
      const ci = nodeIndex.get(br.controlFromNetId);
      const cj = nodeIndex.get(br.controlToNetId);
      if (fi !== undefined && ci !== undefined) G[fi][ci] += coeff;
      if (fi !== undefined && cj !== undefined) G[fi][cj] -= coeff;
      if (ti !== undefined && ci !== undefined) G[ti][ci] -= coeff;
      if (ti !== undefined && cj !== undefined) G[ti][cj] += coeff;
    };
    const sI = (iVal: number) => { if (fi !== undefined) I[fi] += iVal; if (ti !== undefined) I[ti] -= iVal; };

    switch (br.componentType) {
      case 'resistor': sG(br.conductance ?? (1 / br.value)); break;
      case 'capacitor': sG(1e-12); break;
      case 'inductor': sG(1e9); break;
      case 'voltage_source': {
        sG(1e9);
        sI(br.value * 1e9);
        break;
      }
      case 'current_source': {
        if (fi !== undefined) I[fi] -= br.value;
        if (ti !== undefined) I[ti] += br.value;
        sG(1e-9);
        break;
      }
      case 'led':
      case 'diode': {
        const gd = br.componentType === 'led' ? 0.01 : 0.02;
        sG(gd);
        if (br.forwardVoltage > 0) {
          if (fi !== undefined) I[fi] += br.forwardVoltage * gd;
          if (ti !== undefined) I[ti] -= br.forwardVoltage * gd;
        }
        break;
      }
      case 'voltmeter': sG(1e-14); break;
      case 'ammeter': sG(1e14); break;
      case 'switch': sG(br.conductance ?? 1e-12); break;
      case 'transformer': {
        if (br.branchType === 'primary') sG(br.conductance ?? 10);
        else { sG(1e9); sC((br.gain ?? 1) * 1e9); }
        break;
      }
      case 'vcvs': {
        if (br.branchType === 'control') sG(1e-12);
        else { sG(1e9); sC((br.gain ?? 1) * 1e9); }
        break;
      }
      case 'ccvs': {
        if (br.branchType === 'control') sG(br.conductance ?? 1e6);
        else { sG(1e9); sC((br.gain ?? 1) * (br.senseConductance ?? 1) * 1e9); }
        break;
      }
      case 'vccs': {
        if (br.branchType === 'control') sG(1e-12);
        else { sG(1e-12); sC(br.gain ?? 1); }
        break;
      }
      case 'cccs': {
        if (br.branchType === 'control') sG(br.conductance ?? 1e6);
        else { sG(1e-12); sC((br.gain ?? 1) * (br.senseConductance ?? 1)); }
        break;
      }
      case 'nmos':
      case 'pmos': {
        if (br.branchType === 'gate') sG(1e-12);
        else { sG(1e-12); sI(br.value); }
        break;
      }
      case 'relay': sG(br.conductance ?? 1e-12); break;
      default: sG(br.conductance ?? (1 / 1000));
    }
  });

  const V = realGaussianSolve(G, I);
  const result = new Map<string, number>();
  result.set(groundNetId, 0);
  nonGroundNodes.forEach((n, i) => result.set(n.id, V[i] ?? 0));
  return result;
}

// ============================================================
// 通用错误结果
// ============================================================

function makeErrorResult(msg: string, startTime: number): SimulationResult {
  return {
    success: false,
    errorMessage: msg,
    nodes: [],
    branches: [],
    waveforms: [],
    totalPower: 0,
    simulationTime: Date.now() - startTime,
  };
}
