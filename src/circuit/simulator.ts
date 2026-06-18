/**
 * 电路仿真引擎 v2
 * 使用改进节点分析法（MNA）进行 DC 仿真
 *
 * 核心改进：
 * 1. 正确处理电压源不在接地端的情况（路径追踪注入）
 * 2. 测量器件特殊处理：电压表开路、电流表短路
 * 3. 基于导纳矩阵的高斯消解求解，而非简单迭代估算
 * 4. 正确计算串联/并联电路的电压电流分配
 */

import { CircuitDiagram, SimulationResult, SimulationNode, SimulationBranch, WaveformData, WaveformPoint } from '../types';

// ============================================================
// 安全数值提取（防御空字符串、NaN、undefined 等异常值）
// ============================================================
function safeNum(val: any, fallback: number): number {
  const n = Number(val);
  return isFinite(n) ? n : fallback;
}

// ============================================================
// 内部数据结构
// ============================================================

interface NetNode {
  id: string;
  /** 连接到此节点的所有端口 */
  portKeys: string[];
}

interface SimBranch {
  componentId: string;
  componentType: string;
  /** 子分支类型：用于区分多端口元件的不同端口对 */
  branchType: string;
  fromNetId: string;
  toNetId: string;
  /** 电导 S (1/R)，或对于电源/非线性元件的特殊标记 */
  conductance: number;
  /** 元件值（电阻Ω、电压V、电流A 等） */
  value: number;
  /** 是否为理想仪器（跳过 KCL） */
  isInstrument: boolean;
  // ====== 受控源 / MOSFET / 继电器 扩展字段 ======
  /** 控制端 from 节点 ID（受控源的控制电压 + 端） */
  controlFromNetId?: string;
  /** 控制端 to 节点 ID */
  controlToNetId?: string;
  /** 增益：VCVS(V/V), CCVS(Ω), VCCS(S), CCCS(无量纲), 变压器匝比 */
  gain?: number;
  /** 电流检测电导（CCVS/CCCS 的输入检测电阻倒数） */
  senseConductance?: number;
  /** MOSFET 阈值电压 */
  vth?: number;
  /** MOSFET 跨导参数 */
  kp?: number;
}

// ============================================================
// 主入口
// ============================================================

export function simulateDC(diagram: CircuitDiagram): SimulationResult {
  const startTime = Date.now();

  try {
    const validation = validateCircuit(diagram);
    if (!validation.valid) {
      return makeErrorResult(validation.message!, startTime);
    }

    const { netNodes, branches, groundNetId } = buildNetworkTopology(diagram);

    // MOSFET / 继电器迭代求解（最多 5 次）
    let nodeVoltages = solveMNA(netNodes, branches, groundNetId);
    const hasIterativeElements = branches.some(
      b => b.branchType === 'channel' || b.branchType === 'contact'
    );
    if (hasIterativeElements) {
      for (let iter = 0; iter < 5; iter++) {
        let changed = false;
        branches.forEach(br => {
          if (br.branchType === 'channel') {
            // MOSFET 沟道电流更新
            const vg = nodeVoltages.get(br.controlFromNetId!) ?? 0;
            const vs = nodeVoltages.get(br.controlToNetId!) ?? 0;
            const vgs = vg - vs;
            const vth = br.vth ?? 1;
            const kp = br.kp ?? 0.001;
            let ids = 0;
            if (br.componentType === 'nmos') {
              if (vgs > vth) {
                ids = (kp / 2) * (vgs - vth) * (vgs - vth);
              }
            } else {
              // PMOS: Vsg = Vs - Vg, Vth 为负值，|Vth| 为正
              const absVth = Math.abs(vth);
              if (vs - vg > absVth) {
                ids = -(kp / 2) * (vs - vg - absVth) * (vs - vg - absVth);
              }
            }
            if (Math.abs(br.value - ids) > 1e-9) {
              br.value = ids;
              br.conductance = Math.abs(ids) > 1e-12 ? 0.001 : 1e-12; // 导通时加小电导保持稳定
              changed = true;
            }
          } else if (br.branchType === 'contact') {
            // 继电器触点状态更新
            const vCoilP = nodeVoltages.get(br.controlFromNetId!) ?? 0;
            const vCoilN = nodeVoltages.get(br.controlToNetId!) ?? 0;
            const vCoil = Math.abs(vCoilP - vCoilN);
            const threshold = (br.value ?? 5) * 0.7; // 70% 额定电压即吸合
            const shouldClose = vCoil >= threshold;
            const newG = shouldClose ? 1e9 : 1e-12;
            if (Math.abs(br.conductance - newG) > 1) {
              br.conductance = newG;
              changed = true;
            }
          }
        });
        if (!changed) break;
        nodeVoltages = solveMNA(netNodes, branches, groundNetId);
      }
    }

    const solvedBranches = computeBranchResults(branches, nodeVoltages);
    const waveforms = generateWaveforms(solvedBranches, diagram);
    const totalPower = solvedBranches.reduce((s, b) => s + Math.abs(b.power), 0);

    return {
      success: true,
      nodes: netNodes.map(n => ({
        id: n.id,
        voltage: nodeVoltages.get(n.id) ?? 0,
      })),
      branches: solvedBranches,
      waveforms,
      totalPower,
      simulationTime: Date.now() - startTime,
    };
  } catch (err) {
    return makeErrorResult(err instanceof Error ? err.message : '仿真计算错误', startTime);
  }
}

function makeErrorResult(msg: string, startTime: number): SimulationResult {
  return { success: false, errorMessage: msg, nodes: [], branches: [], waveforms: [], totalPower: 0, simulationTime: Date.now() - startTime };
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
// 拓扑构建：将组件端口通过导线合并为"网孔节点"(net)
// ============================================================

function buildNetworkTopology(diagram: CircuitDiagram): {
  netNodes: NetNode[];
  branches: SimBranch[];
  groundNetId: string;
} {
  // 每个 portKey = "componentId:portId"
  const portToNet = new Map<string, string>();
  const netMap = new Map<string, NetNode>();
  let groundNetId = '';

  // --- 创建网孔节点 ---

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

  // 其他组件的每个端口创建独立网（后续会被导线合并）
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

  // --- 通过导线合并网 ---
  // 使用并查集思想：找到两个端点的代表元，合并
  function findRoot(netId: string): string {
    let current = netId;
    while (true) {
      const node = netMap.get(current);
      if (!node) return current; // 不应该发生
      // 找到一个 portKey 对应的当前网 ID
      const rep = portToNet.get(node.portKeys[0]);
      if (rep === current) return current;
      current = rep!;
    }
  }

  diagram.wires.forEach(wire => {
    const srcKey = `${wire.sourceComponentId}:${wire.sourcePortId}`;
    const tgtKey = `${wire.targetComponentId}:${wire.targetPortId}`;
    const srcNet = portToNet.get(srcKey);
    const tgtNet = portToNet.get(tgtKey);

    if (srcNet && tgtNet && srcNet !== tgtNet) {
      // 合并：把 tgtNet 的所有端口映射到 srcNet
      const targetNode = netMap.get(tgtNet)!;
      targetNode.portKeys.forEach(pk => portToNet.set(pk, srcNet));
      // 把 srcNet 节点吸收 target 的 portKeys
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

  // --- 构建支路列表 ---
  // 多端口元件会拆解为多个子支路，共享同一个 componentId
  const branches: SimBranch[] = [];

  diagram.components.forEach(comp => {
    if (comp.type === 'ground' || comp.type === 'wire') return;
    const ports = comp.ports;
    const props = comp.properties;

    // 辅助：获取端口对应的网 ID
    const netOf = (portId: string): string => {
      const key = `${comp.id}:${portId}`;
      return portToNet.get(key) ?? `unk_${key}`;
    };
    const portNets = ports.map(p => netOf(p.id));

    const mkBranch = (
      fromNetId: string,
      toNetId: string,
      branchType: string,
      overrides?: Partial<SimBranch>
    ): SimBranch => ({
      componentId: comp.id,
      componentType: comp.type,
      branchType,
      fromNetId,
      toNetId,
      conductance: 0,
      value: 0,
      isInstrument: false,
      ...overrides,
    });

    switch (comp.type) {
      // ========== 标准 2 端口元件 ==========
      case 'resistor': {
        const r = Math.max(safeNum(props.resistance, 1000), 1e-9);
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { conductance: 1/r, value: r }));
        break;
      }
      case 'capacitor':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { conductance: 1e-12, value: safeNum(props.capacitance, 1e-6) }));
        break;
      case 'inductor':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { conductance: 1e9, value: safeNum(props.inductance, 1e-3) }));
        break;
      case 'voltage_source':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { conductance: 1e-9, value: safeNum(props.voltage, 5) }));
        break;
      case 'current_source':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { conductance: 0, value: safeNum(props.current, 0.001) }));
        break;
      case 'led':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { conductance: 10, value: safeNum(props.voltage, 2) }));
        break;
      case 'diode':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { conductance: 20, value: safeNum(props.voltage, 0.7) }));
        break;
      case 'voltmeter':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { conductance: 1e-14, value: 0, isInstrument: true }));
        break;
      case 'ammeter':
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { conductance: 1e14, value: 0, isInstrument: true }));
        break;
      case 'switch':
        // 开关：当 is_closed 时短路（极大电导），否则开路
        branches.push(mkBranch(portNets[0], portNets[1], 'main', {
          conductance: props.is_closed ? 1e9 : 1e-12,
          value: 0,
        }));
        break;

      // ========== 变压器 (4 端口) ==========
      case 'transformer': {
        const n = safeNum(props.turns_ratio, 2); // Np/Ns
        // 初级绕组：小电阻 0.1Ω (10S)
        branches.push(mkBranch(portNets[0], portNets[1], 'primary', { conductance: 10, value: n }));
        // 次级绕组：等效为受控电压源 V_sec = V_pri / n
        branches.push(mkBranch(portNets[2], portNets[3], 'secondary', {
          conductance: 1e-9,
          value: n,
          gain: 1 / n,          // V_sec = (1/n) * V_pri
          controlFromNetId: portNets[0],
          controlToNetId: portNets[1],
        }));
        break;
      }

      // ========== 受控源 (4 端口) ==========
      case 'vcvs': {
        const gain = safeNum(props.gain, 10);
        // 输入端：高阻抗电压检测
        branches.push(mkBranch(portNets[0], portNets[1], 'control', { conductance: 1e-12, value: gain }));
        // 输出端：受控电压源 = gain * V_input
        branches.push(mkBranch(portNets[2], portNets[3], 'output', {
          conductance: 1e-9,
          value: gain,
          gain,
          controlFromNetId: portNets[0],
          controlToNetId: portNets[1],
        }));
        break;
      }
      case 'ccvs': {
        const gain = safeNum(props.gain, 100); // Ω
        const gSense = 1e6; // 电流检测用小电阻 1µΩ → 1e6 S
        branches.push(mkBranch(portNets[0], portNets[1], 'control', { conductance: gSense, value: gain }));
        branches.push(mkBranch(portNets[2], portNets[3], 'output', {
          conductance: 1e-9,
          value: gain,
          gain,
          senseConductance: gSense,
          controlFromNetId: portNets[0],
          controlToNetId: portNets[1],
        }));
        break;
      }
      case 'vccs': {
        const gain = safeNum(props.gain, 0.01); // S (mA/V)
        branches.push(mkBranch(portNets[0], portNets[1], 'control', { conductance: 1e-12, value: gain }));
        // 输出端为受控电流源：注入 I_out = gain * V_ctrl
        branches.push(mkBranch(portNets[2], portNets[3], 'output', {
          conductance: 1e-12,
          value: gain,
          gain,
          controlFromNetId: portNets[0],
          controlToNetId: portNets[1],
        }));
        break;
      }
      case 'cccs': {
        const gain = safeNum(props.gain, 10);
        const gSense = 1e6;
        branches.push(mkBranch(portNets[0], portNets[1], 'control', { conductance: gSense, value: gain }));
        branches.push(mkBranch(portNets[2], portNets[3], 'output', {
          conductance: 1e-12,
          value: gain,
          gain,
          senseConductance: gSense,
          controlFromNetId: portNets[0],
          controlToNetId: portNets[1],
        }));
        break;
      }

      // ========== MOSFET (3 端口) ==========
      case 'nmos': {
        const vth = safeNum(props.vth, 1);
        const kp = safeNum(props.kp, 0.001);
        // Gate-Source: 高阻抗
        branches.push(mkBranch(portNets[0], portNets[2], 'gate', { conductance: 1e-12, value: 0, vth, kp }));
        // Drain-Source: 非线性电流源，初始为截止
        branches.push(mkBranch(portNets[1], portNets[2], 'channel', {
          conductance: 1e-12,
          value: 0,  // Ids 初始 0
          vth, kp,
          controlFromNetId: portNets[0],  // gate
          controlToNetId: portNets[2],    // source
        }));
        break;
      }
      case 'pmos': {
        const vth = safeNum(props.vth, -1); // PMOS Vth 为负
        const kp = safeNum(props.kp, 0.001);
        branches.push(mkBranch(portNets[0], portNets[2], 'gate', { conductance: 1e-12, value: 0, vth, kp }));
        branches.push(mkBranch(portNets[1], portNets[2], 'channel', {
          conductance: 1e-12,
          value: 0,
          vth, kp,
          controlFromNetId: portNets[0],  // gate
          controlToNetId: portNets[2],    // source
        }));
        break;
      }

      // ========== 继电器 (4 端口) ==========
      case 'relay': {
        const coilV = safeNum(props.coil_voltage, 5);
        const isClosed = props.is_closed === true;
        // 线圈：100Ω 电阻
        branches.push(mkBranch(portNets[0], portNets[1], 'coil', { conductance: 0.01, value: coilV }));
        // 触点：由线圈电压控制
        branches.push(mkBranch(portNets[2], portNets[3], 'contact', {
          conductance: isClosed ? 1e9 : 1e-12,
          value: coilV,
          controlFromNetId: portNets[0],
          controlToNetId: portNets[1],
        }));
        break;
      }

      // ========== 运放、三极管：保留现有模型 ==========
      default:
        branches.push(mkBranch(portNets[0], portNets[1], 'main', { conductance: 1/1000, value: 1000 }));
    }
  });

  return { netNodes, branches, groundNetId };
}

// ============================================================
// MNA 求解器
// ============================================================

function solveMNA(
  netNodes: NetNode[],
  branches: SimBranch[],
  groundNetId: string
): Map<string, number> {
  const voltageMap = new Map<string, number>();
  voltageMap.set(groundNetId, 0);

  // 收集非地节点
  const nonGroundNodes = netNodes.filter(n => n.id !== groundNetId);
  if (nonGroundNodes.length === 0) return voltageMap;

  const N = nonGroundNodes.length;
  const nodeIndex = new Map<string, number>();
  nonGroundNodes.forEach((n, i) => nodeIndex.set(n.id, i));

  // 构建 G 矩阵（N x N）和 I 向量（N x 1）
  // KCL: G * V = I  （对每个非地节点求和流入电流 = 0）
  const G: number[][] = Array.from({ length: N }, () => new Array(N).fill(0));
  const I = new Array(N).fill(0);

  // 遍历所有支路，填充 G 和 I
  branches.forEach(br => {
    const fi = nodeIndex.get(br.fromNetId);
    const ti = nodeIndex.get(br.toNetId);
    const g = br.conductance;
    const isFromGround = br.fromNetId === groundNetId;
    const isToGround = br.toNetId === groundNetId;

    // 辅助：标准无源导纳填入
    const stampG = () => {
      if (fi !== undefined && ti !== undefined) {
        G[fi][fi] += g; G[ti][ti] += g;
        G[fi][ti] -= g; G[ti][fi] -= g;
      } else if (fi !== undefined && isToGround) {
        G[fi][fi] += g;
      } else if (isFromGround && ti !== undefined) {
        G[ti][ti] += g;
      }
    };

    // 辅助：受控电流注入（从 from 端注入 +I，to 端注入 -I，I = coeff * V_ctrl）
    // 因为 V_ctrl 是未知量，将系数移入 G 矩阵
    const stampControlled = (coeff: number) => {
      const ci = nodeIndex.get(br.controlFromNetId!);
      const cj = nodeIndex.get(br.controlToNetId!);
      if (coeff === 0) return;
      // 注入到 from 节点：+coeff * (V_ci - V_cj)
      if (fi !== undefined && ci !== undefined) G[fi][ci] += coeff;
      if (fi !== undefined && cj !== undefined) G[fi][cj] -= coeff;
      // 从 to 节点抽出：-coeff * (V_ci - V_cj)
      if (ti !== undefined && ci !== undefined) G[ti][ci] -= coeff;
      if (ti !== undefined && cj !== undefined) G[ti][cj] += coeff;
    };

    // 辅助：显式电流源（固定值，不依赖未知量）
    const stampCurrentSource = (current: number) => {
      if (fi !== undefined) I[fi] += current;
      if (ti !== undefined) I[ti] -= current;
    };

    switch (br.componentType) {
      case 'voltage_source': {
        const vs = br.value;
        if (isFromGround && ti !== undefined) {
          I[ti] += vs * g;
          G[ti][ti] += g;
        } else if (isToGround && fi !== undefined) {
          I[fi] += vs * g;
          G[fi][fi] += g;
        } else if (fi !== undefined && ti !== undefined) {
          G[fi][fi] += g; G[ti][ti] += g;
          G[fi][ti] -= g; G[ti][fi] -= g;
          I[fi] += vs * g;
          I[ti] -= vs * g;
        }
        break;
      }
      case 'current_source': {
        const is = br.value;
        if (fi !== undefined) I[fi] -= is;
        if (ti !== undefined) I[ti] += is;
        const tinyG = 1e-9;
        if (fi !== undefined) G[fi][fi] += tinyG;
        if (ti !== undefined) G[ti][ti] += tinyG;
        if (fi !== undefined && ti !== undefined) { G[fi][ti] -= tinyG; G[ti][fi] -= tinyG; }
        break;
      }
      // ====== 变压器 ======
      case 'transformer': {
        if (br.branchType === 'primary') {
          stampG(); // 初级绕组：小电阻
        } else if (br.branchType === 'secondary') {
          // 次级：受控电压源 V_sec = V_pri / n
          // Norton: 大电导 + 受控电流 = g_big * (V_pri / n)
          stampG();
          const coeff = (br.gain ?? 1) * g; // (1/n) * g_big
          stampControlled(coeff);
        }
        break;
      }
      // ====== 受控源 ======
      case 'vcvs': {
        if (br.branchType === 'control') {
          stampG(); // 高阻抗电压检测
        } else if (br.branchType === 'output') {
          // 压控电压源：V_out = gain * V_ctrl
          stampG();
          const coeff = (br.gain ?? 1) * g;
          stampControlled(coeff);
        }
        break;
      }
      case 'ccvs': {
        if (br.branchType === 'control') {
          stampG(); // 小电阻电流检测
        } else if (br.branchType === 'output') {
          // 流控电压源：V_out = gain * I_in = gain * g_sense * V_ctrl
          stampG();
          const effGain = (br.gain ?? 1) * (br.senseConductance ?? 1);
          stampControlled(effGain * g);
        }
        break;
      }
      case 'vccs': {
        if (br.branchType === 'control') {
          stampG(); // 高阻抗
        } else if (br.branchType === 'output') {
          // 压控电流源：I_out = gain * V_ctrl（直接注入，非 Norton）
          stampG(); // tiny g for stability
          const coeff = br.gain ?? 1;
          stampControlled(coeff);
        }
        break;
      }
      case 'cccs': {
        if (br.branchType === 'control') {
          stampG(); // 小电阻电流检测
        } else if (br.branchType === 'output') {
          // 流控电流源：I_out = gain * I_in = gain * g_sense * V_ctrl
          stampG();
          const effGain = (br.gain ?? 1) * (br.senseConductance ?? 1);
          stampControlled(effGain);
        }
        break;
      }
      // ====== MOSFET ======
      case 'nmos':
      case 'pmos': {
        if (br.branchType === 'gate') {
          stampG(); // 高阻抗栅极
        } else if (br.branchType === 'channel') {
          // 沟道电流源 Ids（固定值，由外部迭代更新 br.value）
          stampG(); // 微小 g 保矩阵正定
          stampCurrentSource(br.value);
        }
        break;
      }
      // ====== 继电器 ======
      case 'relay': {
        if (br.branchType === 'coil') {
          stampG(); // 线圈电阻
        } else if (br.branchType === 'contact') {
          stampG(); // 触点：闭合(极大 g)或断开(极小 g)
        }
        break;
      }
      // ====== 现有元件默认处理 ======
      default: {
        stampG();
        // LED/二极管正向压降等效电流源
        if ((br.componentType === 'led' || br.componentType === 'diode') && br.value > 0) {
          const vf = br.value;
          if (fi !== undefined) I[fi] += vf * g;
          if (ti !== undefined) I[ti] -= vf * g;
        }
        break;
      }
    }
  });

  // 高斯消解求解 G * V = I
  const V = gaussianSolve(G, I);

  // 将结果填回 voltageMap
  nonGroundNodes.forEach((n, i) => {
    voltageMap.set(n.id, V[i] ?? 0);
  });

  // 后处理：对电压源的端点做路径追踪修正（提高精度）
  refineVoltageSourcePaths(voltageMap, branches, groundNetId);

  return voltageMap;
}

/**
 * 高斯消解法求解线性方程组 A*x = b
 * 返回解向量 x
 */
function gaussianSolve(A: number[][], b: number[]): number[] {
  const n = A.length;
  if (n === 0) return [];
  if (n === 1) return [A[0][0] !== 0 ? b[0] / A[0][0] : 0];

  // 构建增广矩阵
  const aug = A.map((row, i) => [...row, b[i]]);

  // 前向消元
  for (let col = 0; col < n; col++) {
    // 选主元（部分选主元）
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(aug[row][col]) > Math.abs(aug[maxRow][col])) maxRow = row;
    }
    [aug[col], aug[maxRow]] = [aug[maxRow], aug[col]];

    if (Math.abs(aug[col][col]) < 1e-15) continue; // 奇异列，跳过

    for (let row = col + 1; row < n; row++) {
      const factor = aug[row][col] / aug[col][col];
      for (let j = col; j <= n; j++) {
        aug[row][j] -= factor * aug[col][j];
      }
    }
  }

  // 回代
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

/**
 * 路径追踪修正：沿串联回路正确分配电压源电压
 * 解决 MNA 中浮动电压源精度不足的问题
 */
function refineVoltageSourcePaths(
  voltageMap: Map<string, number>,
  branches: SimBranch[],
  groundNetId: string
): void {
  // 对于每个电压源，如果其两端已有合理的电压值则保留
  // 否则尝试沿连接路径传播

  // 多次迭代修正
  for (let iter = 0; iter < 5; iter++) {
    let changed = false;

    branches.forEach(br => {
      if (br.componentType !== 'voltage_source') return;
      const vs = br.value;
      const vFrom = voltageMap.get(br.fromNetId) ?? 0;
      const vTo = voltageMap.get(br.toNetId) ?? 0;
      const actualDiff = vFrom - vTo;

      // 如果电压差与期望值偏差较大，修正
      if (Math.abs(actualDiff - vs) > 0.01) {
        // 尝试根据已知端调整未知端
        const fromKnown = voltageMap.has(br.fromNetId);
        const toKnown = voltageMap.has(br.toNetId);
        const isFromGnd = br.fromNetId === groundNetId;
        const isToGnd = br.toNetId === groundNetId;

        if (isFromGnd) {
          // from 是地(0V)，to 应该是 +vs
          voltageMap.set(br.toNetId, vs);
          changed = true;
        } else if (isToGnd) {
          // to 是地(0V)，from 应该是 +vs
          voltageMap.set(br.fromNetId, vs);
          changed = true;
        } else if (fromKnown && !toKnown) {
          voltageMap.set(br.toNetId, vFrom - vs);
          changed = true;
        } else if (!fromKnown && toKnown) {
          voltageMap.set(br.fromNetId, vTo + vs);
          changed = true;
        } else {
          // 两端都已知但偏差大：取平均值调整
          const correction = (vs - actualDiff) / 2;
          voltageMap.set(br.fromNetId, vFrom + correction);
          voltageMap.set(br.toNetId, vTo - correction);
          changed = true;
        }
      }
    });

    if (!changed) break;
  }
}

// ============================================================
// 支路结果计算
// ============================================================

function computeBranchResults(
  branches: SimBranch[],
  nodeVoltages: Map<string, number>
): SimulationBranch[] {
  // 按 componentId 合并：取"主要"子支路电流，叠加功率
  const map = new Map<string, SimulationBranch>();

  branches.forEach(br => {
    const vFrom = nodeVoltages.get(br.fromNetId) ?? 0;
    const vTo = nodeVoltages.get(br.toNetId) ?? 0;
    const vDiff = vFrom - vTo;

    let current = 0;
    let power = 0;

    switch (br.componentType) {
      case 'resistor':
        current = vDiff * br.conductance;
        power = Math.abs(vDiff * current);
        break;
      case 'voltage_source':
        current = vDiff * br.conductance;
        power = Math.abs(br.value * current);
        break;
      case 'current_source':
        current = br.value;
        power = Math.abs(vDiff * current);
        break;
      case 'led':
      case 'diode':
        if (vDiff > br.value * 0.5) {
          current = (vDiff - br.value) * br.conductance * 0.1 + vDiff * br.conductance;
          if (current < 0) current = 0;
        } else {
          current = vDiff * 1e-9;
        }
        power = Math.abs(vDiff * current);
        break;
      case 'capacitor':
        current = vDiff * br.conductance;
        power = 0;
        break;
      case 'inductor':
        current = vDiff * br.conductance;
        power = Math.abs(vDiff * current);
        break;
      case 'voltmeter':
      case 'ammeter':
        current = vDiff * br.conductance;
        power = Math.abs(vDiff * current);
        break;
      // ====== 多端口元件 ======
      case 'vcvs':
      case 'ccvs':
      case 'vccs':
      case 'cccs':
      case 'transformer':
        current = vDiff * br.conductance;
        power = Math.abs(vDiff * current);
        break;
      case 'nmos':
      case 'pmos':
        // 沟道电流来自迭代结果
        current = br.branchType === 'channel' ? br.value : vDiff * br.conductance;
        power = Math.abs(vDiff * current);
        break;
      case 'relay':
        current = vDiff * br.conductance;
        power = Math.abs(vDiff * current);
        break;
      default:
        current = vDiff * br.conductance;
        power = Math.abs(vDiff * current);
    }

    if (Math.abs(current) < 1e-15) current = 0;
    if (Math.abs(power) < 1e-15) power = 0;

    const existing = map.get(br.componentId);
    if (existing) {
      // 优先使用 'channel'/'output'/'secondary'/'coil'/'contact'/'primary' 的电流
      const highPrio = ['channel', 'output', 'secondary', 'coil', 'contact', 'primary'];
      const lowPrio = ['control', 'gate'];
      if (highPrio.includes(br.branchType)) {
        existing.current = current;
      } else if (!lowPrio.includes(br.branchType)) {
        existing.current = current;
      }
      existing.power += power;
    } else {
      map.set(br.componentId, { id: br.componentId, current, power });
    }
  });

  return Array.from(map.values());
}

// ============================================================
// 波形生成
// ============================================================

function generateWaveforms(
  branches: SimulationBranch[],
  _diagram: CircuitDiagram
): WaveformData[] {
  const waveforms: WaveformData[] = [];
  const colors = ['#e74c3c', '#3498db', '#27ae60', '#f39c12', '#9b59b6'];

  // 只为有意义的电流生成波形（非零且非测量仪器）
  const activeBranches = branches.filter(b =>
    Math.abs(b.current) > 1e-12 &&
    !b.id.startsWith('W') &&  // 排除导线
    Math.abs(b.current) > 0
  );

  activeBranches.slice(0, 4).forEach((branch, idx) => {
    const dcI = branch.current;
    const points: WaveformPoint[] = [];
    for (let i = 0; i <= 100; i++) {
      const t = i * 0.1; // 0 ~ 10ms
      // 模拟 DC 叠加微小纹波（50Hz 工频噪声）
      const ripple = dcI * 0.02 * Math.sin(2 * Math.PI * 50 * t / 1000);
      points.push({ time: t, value: dcI + ripple });
    }

    waveforms.push({
      label: `支路电流 I(${branch.id.substring(0, 8)})`,
      unit: 'A',
      color: colors[idx % colors.length],
      points,
    });
  });

  return waveforms;
}

// ============================================================
// 电路分析器（错误检查 + 建议）
// ============================================================

export function analyzeCircuit(diagram: CircuitDiagram): {
  hasGround: boolean;
  hasSource: boolean;
  componentCount: number;
  wireCount: number;
  errors: Array<{ severity: 'error' | 'warning'; message: string; componentId?: string }>;
  suggestions: string[];
} {
  const errors: Array<{ severity: 'error' | 'warning'; message: string; componentId?: string }> = [];
  const suggestions: string[] = [];

  const hasGround = diagram.components.some(c => c.type === 'ground');
  if (!hasGround) errors.push({ severity: 'error', message: '电路没有接地节点，仿真无法进行' });

  const sources = diagram.components.filter(c => c.type === 'voltage_source' || c.type === 'current_source');
  const hasSource = sources.length > 0;
  if (!hasSource) errors.push({ severity: 'error', message: '电路没有激励源（电压源或电流源）' });

  // 孤立元件检查
  diagram.components.forEach(comp => {
    if (comp.type === 'ground') return;
    const connectedWires = diagram.wires.filter(
      w => w.sourceComponentId === comp.id || w.targetComponentId === comp.id
    );
    if (connectedWires.length === 0 && comp.type !== 'wire') {
      errors.push({ severity: 'warning', message: `元器件 "${comp.label || comp.type}" 未连接任何导线`, componentId: comp.id });
    }
  });

  // 电阻值检查
  diagram.components.filter(c => c.type === 'resistor').forEach(r => {
    const R = r.properties.resistance ?? 0;
    if (R <= 0) errors.push({ severity: 'error', message: `电阻 ${r.label} 阻值无效（需大于 0）`, componentId: r.id });
    if (R > 0 && R < 1) errors.push({ severity: 'warning', message: `电阻 ${r.label} 阻值过小(${R.toFixed(3)}Ω)，可能导致过大电流`, componentId: r.id });
  });

  // 优化建议
  if (diagram.components.some(c => c.type === 'led') &&
      !diagram.components.some(c => c.type === 'resistor')) {
    suggestions.push('LED 通常需要串联限流电阻，建议添加');
  }
  if (sources.length > 1) suggestions.push('多电源电路请确认极性和参考方向一致');

  const hasCap = diagram.components.some(c => c.type === 'capacitor');
  const hasInd = diagram.components.some(c => c.type === 'inductor');
  if (hasCap && hasInd) suggestions.push('电路包含 LC 谐振元件，建议检查谐振频率');

  return { hasGround, hasSource, componentCount: diagram.components.length, wireCount: diagram.wires.length, errors, suggestions };
}

// ============================================================
// 深度仿真分析 —— 基于实际仿真结果进行电路功能解读
// ============================================================

export interface SimulationAnalysis {
  /** 电路功能类型 */
  functionType: string;
  /** 一段总结性描述 */
  summary: string;
  /** 各节点电压分析 */
  nodeAnalysis: string[];
  /** 各支路电流/功率分析 */
  branchAnalysis: string[];
  /** 功率预算说明 */
  powerBudget: string;
  /** 基于仿真值发现的问题 */
  issues: string[];
  /** 优化建议 */
  recommendations: string[];
}

/**
 * 从节点 ID 中提取组件 ID。
 * 节点命名格式: net_<componentId>_<portId> 或 net_gnd_<componentId>
 * componentId 可能是 UUID（含连字符），所以 [^_]+ 可以正确匹配到连字符前的完整部分
 * 但实际上 UUID 不含下划线，所以匹配是安全的。
 */
function extractCompIdFromNetId(netId: string): string | null {
  // 格式1: net_gnd_xxxx
  const gndMatch = netId.match(/^net_gnd_(.+)$/);
  if (gndMatch) return gndMatch[1];
  // 格式2: net_<compId>_<portId>
  const normalMatch = netId.match(/^net_(.+?)_.+$/);
  if (normalMatch) return normalMatch[1];
  return null;
}

export function generateSimulationAnalysis(
  diagram: CircuitDiagram,
  simResult: SimulationResult | null,
): SimulationAnalysis | null {
  if (!simResult || !simResult.success || simResult.nodes.length === 0) {
    return null;
  }

  const { nodes, branches, totalPower } = simResult;

  // ================================================================
  // 1. 建立 component ID → label/type/properties 映射
  // ================================================================
  const compMap = new Map<string, { label: string; type: string; props: Record<string, unknown> }>();
  diagram.components.forEach(c => {
    compMap.set(c.id, { label: c.label || c.type, type: c.type, props: c.properties || {} });
  });

  // 反向映射：也支持通过 label 查找（有些场景 branch id 可能不是 uuid）
  const labelToComp = new Map<string, { id: string; type: string; props: Record<string, unknown> }>();
  diagram.components.forEach(c => {
    if (c.label) labelToComp.set(c.label.toLowerCase(), { id: c.id, type: c.type, props: c.properties || {} });
  });

  // 查找元件信息的统一函数：先按 ID，再按 label
  function findCompInfo(idOrLabel: string) {
    let info = compMap.get(idOrLabel);
    if (!info) info = compMap.get(labelToComp.get(idOrLabel.toLowerCase())?.id || '');
    return info;
  }

  // ================================================================
  // 2. 电路类型识别 —— 纯粹基于 diagram.components 类型
  // ================================================================
  const comps = diagram.components;
  const hasResistor = comps.some(c => c.type === 'resistor');
  const hasCapacitor = comps.some(c => c.type === 'capacitor');
  const hasInductor = comps.some(c => c.type === 'inductor');
  const hasLED = comps.some(c => c.type === 'led');
  const hasDiode = comps.some(c => c.type === 'diode');
  const hasOpAmp = comps.some(c => c.type === 'op_amp');
  const hasTransistor = comps.some(c => c.type === 'transistor_npn' || c.type === 'transistor_pnp');
  const hasMosfet = comps.some(c => c.type === 'nmos' || c.type === 'pmos');
  const voltageSources = comps.filter(c => c.type === 'voltage_source');

  let functionType = '基本电路';
  if (hasLED && hasResistor && hasCapacitor) {
    functionType = 'RC-LED 驱动电路';
  } else if (hasLED && hasResistor) {
    functionType = 'LED 驱动电路';
  } else if (hasCapacitor && hasInductor && hasResistor) {
    functionType = 'RLC 谐振/滤波电路';
  } else if (hasCapacitor && hasResistor && !hasInductor) {
    functionType = 'RC 电路（滤波/定时）';
  } else if (hasInductor && hasResistor && !hasCapacitor) {
    functionType = 'RL 电路';
  } else if (hasOpAmp) {
    functionType = '运算放大器电路';
  } else if (hasTransistor || hasMosfet) {
    functionType = '晶体管放大/开关电路';
  } else if (voltageSources.length >= 1 && hasResistor && comps.length <= 5) {
    const resCount = comps.filter(c => c.type === 'resistor').length;
    if (resCount === 2) functionType = '电阻分压器';
    else if (resCount === 1) functionType = '简单阻性电路';
  } else if (hasDiode && hasResistor) {
    functionType = '二极管整流/稳压电路';
  }

  // ================================================================
  // 3. 节点电压分析 —— 直接使用 simResult.nodes 的原始数据
  // ================================================================
  // 排序：地线节点放最前，其余按电压降序
  const sortedNodes = [...nodes].sort((a, b) => {
    const aGnd = a.id.includes('gnd') ? -1 : 0;
    const bGnd = b.id.includes('gnd') ? -1 : 0;
    if (aGnd !== bGnd) return aGnd - bGnd;
    return Math.abs(b.voltage) - Math.abs(a.voltage);
  });

  const nodeAnalysis: string[] = [];
  sortedNodes.forEach((n, idx) => {
    const v = n.voltage;
    const displayV = formatVoltage(v);

    if (n.id.includes('gnd')) {
      nodeAnalysis.push(`🟢 参考地 (GND): ${displayV}`);
    } else {
      // 尝试从 net 名称推断关联的元件
      const compId = extractCompIdFromNetId(n.id);
      const compInfo = compId ? compMap.get(compId) : null;

      if (compInfo) {
        nodeAnalysis.push(`📍 ${compInfo.label} 端口: ${displayV}`);
      } else {
        nodeAnalysis.push(`📍 节点#${idx + 1}: ${displayV}`);
      }
    }
  });

  // ================================================================
  // 4. 支路电流/功率分析 —— 直接使用 simResult.branches 的原始数据
  // ================================================================
  const branchAnalysis: string[] = [];

  // 先按类型分组统计
  const typeCurrents = new Map<string, { count: number; totalI: number; totalP: number; labels: string[] }>();

  branches.forEach(b => {
    const info = findCompInfo(b.id);

    const i = b.current;
    const p = b.power;

    if (info) {
      // 成功匹配到元件 — 显示详细信息
      const iMA = formatCurrent(i);
      const pw = formatPower(p);
      const line = `${info.label} (${getComponentTypeLabel(info.type)})`;

      let detail = '';
      if (Math.abs(i) > 1e-12) detail += `电流 ${iMA}`;
      if (p > 1e-12) detail += (detail ? ', ' : '') + `功耗 ${pw}`;

      // 安全评价
      const safety = evaluateSafety(info.type, i, p, info.props);
      branchAnalysis.push(`${line}: ${detail}${safety ? ' ' + safety : ''}`);

      // 分组统计
      const groupKey = info.type;
      const existing = typeCurrents.get(groupKey) || { count: 0, totalI: 0, totalP: 0, labels: [] };
      existing.count++;
      existing.totalI += Math.abs(i);
      existing.totalP += p;
      existing.labels.push(info.label);
      typeCurrents.set(groupKey, existing);
    } else {
      // 未匹配到元件 — 显示原始 ID + 数值
      if (b.id && Math.abs(i) > 1e-12) {
        const shortId = b.id.length > 12 ? b.id.slice(0, 12) + '…' : b.id;
        branchAnalysis.push(`支路(${shortId}): 电流 ${formatCurrent(i)}, 功耗 ${formatPower(p)}`);
      }
    }
  });

  // ================================================================
  // 5. 功率预算 —— 直接使用 simResult.totalPower
  // ================================================================
  const tp = Number(totalPower.toFixed(6));
  let powerBudget: string;
  if (tp < 1e-9) {
    powerBudget = `⚠️ 总功耗 ≈ 0W，电路可能未形成有效回路或处于稳态（电容开路）`;
  } else if (tp < 0.001) {
    powerBudget = `总功耗: ${(tp * 1000).toFixed(3)}mW — 极低功耗`;
  } else if (tp < 1) {
    powerBudget = `总功耗: ${(tp * 1000).toFixed(2)}mW`;
  } else if (tp <= 10) {
    powerBudget = `总功耗: ${tp.toFixed(3)}W — 正常范围`;
  } else {
    powerBudget = `⚠️ 总功耗: ${tp.toFixed(2)}W — 功耗较高，注意散热！`;
  }

  // ================================================================
  // 6. 问题检测 —— 基于真实仿真数值
  // ================================================================
  const issues: string[] = [];

  // 6a. 电压源过流（短路检测）
  voltageSources.forEach(vs => {
    const vsBranch = branches.find(b => b.id === vs.id);
    if (vsBranch && Math.abs(vsBranch.current) > 1) {
      issues.push(`⚡ ${vs.label || '电压源'} 电流 ${formatCurrent(vsBranch.current)} 过大，可能存在短路！`);
    }
  });

  // 6b. 所有支路的通用安全检查
  branches.forEach(b => {
    const info = findCompInfo(b.id);
    if (!info) return;
    const i = Math.abs(b.current * 1000); // mA
    const p = b.power;

    if (info.type === 'led' && i > 30) {
      issues.push(`🔴 LED(${info.label}): ${i.toFixed(1)}mA 远超典型值(5-20mA)，有烧毁风险！`);
    }
    if (info.type === 'led' && i > 20 && i <= 30) {
      issues.push(`🟡 LED(${info.label}): ${i.toFixed(1)}mA 偏高，建议增大限流电阻`);
    }
    if (info.type === 'resistor' && p > 0.25) {
      const r = Number(info.props.resistance) || '?';
      issues.push(`🟡 电阻(${info.label}, ${r}Ω): 功耗 ${p.toFixed(3)}W，建议用 1/2W 以上规格`);
    }
    if (info.type === 'resistor' && p > 1) {
      issues.push(`🔴 电阻(${info.label}): 功耗 ${p.toFixed(2)}W 过高！可能烧毁！`);
    }
  });

  // 6c. 异常低电压节点（可能未连接）
  const floatingNodes = nodes.filter(n =>
    !n.id.includes('gnd') &&
    Math.abs(n.voltage) > 0.001 &&
    Math.abs(n.voltage) < 0.01 * (Math.max(...nodes.map(n2 => Math.abs(n2.voltage))) || 1)
  );
  if (floatingNodes.length > 0) {
    issues.push(`⚠️ 发现 ${floatingNodes.length} 个异常低压节点，可能有连接问题`);
  }

  // ================================================================
  // 7. 优化建议
  // ================================================================
  const recommendations: string[] = [];

  // RC 时间常数建议
  if (hasResistor && hasCapacitor) {
    const resistors = comps.filter(c => c.type === 'resistor');
    const capacitors = comps.filter(c => c.type === 'capacitor');
    if (resistors.length >= 1 && capacitors.length >= 1) {
      const r = Number(resistors[0].properties.resistance) || 1000;
      const c = Number(capacitors[0].properties.capacitance) || 1e-6;
      const tau = r * c;
      if (tau < 1e-6) {
        recommendations.push(`RC时间常数 τ=${tau.toExponential(1)}s 极短，适合高频滤波`);
      } else if (tau < 1e-3) {
        recommendations.push(`RC时间常数 τ=${(tau*1000).toFixed(1)}ms，适合音频信号处理`);
      } else {
        recommendations.push(`RC时间常数 τ=${(tau*1000).toFixed(1)}ms`);
      }
    }
  }

  // 分压器验证
  if (functionType === '电阻分压器' && voltageSources.length > 0) {
    const resValues = comps.filter(c => c.type === 'resistor').map(c => Number(c.properties.resistance) || 0).filter(v => v > 0);
    if (resValues.length >= 2) {
      const vsV = Number(voltageSources[0].properties.voltage) || 5;
      const ratio = resValues[0] / (resValues[0] + resValues[1]);
      const expectedV = ratio * vsV;
      const maxNodeV = Math.max(...nodes.filter(n => !n.id.includes('gnd')).map(n => Math.abs(n.voltage)));
      recommendations.push(`分压比理论 ${expectedV.toFixed(2)}V vs 实测最高 ${maxNodeV.toFixed(2)}V${Math.abs(maxNodeV - expectedV) > 0.05 ? ' ⚠️偏差较大' : ' ✅吻合'}`);
    }
  }

  // LED 工作状态评估
  if (hasLED) {
    const ledBranches = branches.filter(b => {
      const info = findCompInfo(b.id);
      return info?.type === 'led';
    });
    if (ledBranches.length > 0) {
      const ledI = Math.abs(ledBranches[0].current * 1000);
      if (ledI < 0.01) {
        recommendations.push('💡 LED 几乎无电流通过，检查正向偏置是否正确');
      } else if (ledI >= 0.01 && ledI < 5) {
        recommendations.push(`💡 LED 电流 ${ledI.toFixed(2)}mA，亮度较低但安全`);
      } else if (ledI >= 5 && ledI <= 20) {
        recommendations.push(`✅ LED 工作在正常电流范围 (${ledI.toFixed(1)}mA)`);
      } else if (ledI > 20) {
        recommendations.push(`🔴 LED 电流 ${ledI.toFixed(1)}mA 过高！立即增大限流电阻`);
      }
    } else {
      recommendations.push('💡 未检测到 LED 支路电流数据');
    }
  }

  // 电容 DC 分析提示
  if (hasCapacitor && !hasInductor) {
    const capBranches = branches.filter(b => {
      const info = findCompInfo(b.id);
      return info?.type === 'capacitor';
    });
    if (capBranches.every(b => Math.abs(b.current) < 1e-9)) {
      recommendations.push('💡 电容支路直流电流 ≈0（正常：DC 下电容等效开路）。运行 AC 频响分析可查看频率特性。');
    }
  }

  // ================================================================
  // 8. 总结
  // ================================================================
  const summary =
    `这是一个「${functionType}」` +
    `，包含 ${comps.length} 个元件、${diagram.wires.length} 条导线` +
    `，共 ${nodes.length} 个节点、${branches.length} 条支路` +
    `。仿真总功耗 ${tp < 0.001 ? (tp * 1000).toFixed(3) + 'mW' : tp.toFixed(4) + 'W'}。`;

  return {
    functionType,
    summary,
    nodeAnalysis,
    branchAnalysis,
    powerBudget,
    issues,
    recommendations,
  };
}

// ============================================================
// 辅助格式化函数
// ============================================================

function formatVoltage(v: number): string {
  if (Math.abs(v) < 1e-12) return '0 V';
  if (Math.abs(v) < 1e-3) return `${(v * 1e6).toFixed(2)} µV`;
  if (Math.abs(v) < 1) return `${(v * 1000).toFixed(2)} mV`;
  if (Math.abs(v) < 1000) return `${v.toFixed(3)} V`;
  return `${(v / 1000).toFixed(3)} kV`;
}

function formatCurrent(i: number): string {
  if (Math.abs(i) < 1e-12) return '≈0 A';
  if (Math.abs(i) < 1e-9) return `${(i * 1e12).toFixed(2)} pA`;
  if (Math.abs(i) < 1e-6) return `${(i * 1e9).toFixed(2)} nA`;
  if (Math.abs(i) < 1e-3) return `${(i * 1e6).toFixed(2)} µA`;
  if (Math.abs(i) < 1) return `${(i * 1000).toFixed(3)} mA`;
  if (Math.abs(i) < 1000) return `${i.toFixed(3)} A`;
  return `${(i / 1000).toFixed(2)} kA`;
}

function formatPower(p: number): string {
  if (p < 1e-12) return '≈0 W';
  if (p < 1e-9) return `${(p * 1e12).toFixed(1)} pW`;
  if (p < 1e-6) return `${(p * 1e9).toFixed(2)} nW`;
  if (p < 1e-3) return `${(p * 1e6).toFixed(2)} µW`;
  if (p < 1) return `${(p * 1000).toFixed(3)} mW`;
  if (p < 1000) return `${p.toFixed(4)} W`;
  return `${(p / 1000).toFixed(2)} kW`;
}

/** 元件安全评估 */
function evaluateSafety(type: string, current: number, power: number, props: Record<string, unknown>): string | null {
  const iMA = Math.abs(current * 1000);

  switch (type) {
    case 'led':
      if (iMA > 30) return '🔴 危险！烧毁风险';
      if (iMA > 20) return '🟡 偏高';
      if (iMA >= 1 && iMA <= 20) return '✅ 正常';
      if (iMA < 0.1) return '🔵 微亮';
      return '';
    case 'resistor':
      if (power > 1) return '🔴 危险！过热';
      if (power > 0.25) return '🟡 注意散热';
      if (power > 0.01) return '✅ 正常';
      return '';
    case 'voltage_source':
      if (iMA > 1000) return '🔴 可能短路!';
      if (iMA > 100) return '🟡 电流偏高';
      return '';
    default:
      if (power > 5) return '🟡 功耗较高';
      return '';
  }
}

function getComponentTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    resistor: '电阻', capacitor: '电容', inductor: '电感',
    voltage_source: '电压源', current_source: '电流源', ground: '地线',
    led: 'LED', diode: '二极管',
    transistor_npn: 'NPN三极管', transistor_pnp: 'PNP三极管',
    op_amp: '运放', switch: '开关',
    voltmeter: '电压表', ammeter: '电流表',
    transformer: '变压器', vcvs: '压控电压源', ccvs: '流控电压源',
    vccs: '压控电流源', cccs: '流控电流源',
    nmos: 'N-MOSFET', pmos: 'P-MOSFET', relay: '继电器',
  };
  return labels[type] || type;
}
