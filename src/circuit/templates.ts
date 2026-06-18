/**
 * 教学电路模板
 * 10 个预设电路，涵盖从入门到进阶的常见电路拓扑
 */

import { v4 as uuidv4 } from 'uuid';
import { CircuitDiagram } from '../types';

export interface CircuitTemplate {
  id: string;
  name: string;
  description: string;
  category: 'basic' | 'analog' | 'digital' | 'power';
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  tags: string[];
  thumbnail: string; // emoji 图标
  buildDiagram: () => CircuitDiagram;
}

// ============================================================
// 工厂辅助函数
// ============================================================

function mkDiagram(name: string): CircuitDiagram {
  return {
    id: uuidv4(),
    name,
    components: [],
    wires: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function addComp(
  diagram: CircuitDiagram,
  type: string,
  x: number,
  y: number,
  label: string,
  props: Record<string, unknown> = {}
): string {
  const id = uuidv4();
  const portMap: Record<string, Array<{ id: string; name: string; x: number; y: number }>> = {
    resistor:        [{ id: 'left', name: '+', x: 0, y: 0.5 }, { id: 'right', name: '-', x: 1, y: 0.5 }],
    capacitor:       [{ id: 'left', name: '+', x: 0, y: 0.5 }, { id: 'right', name: '-', x: 1, y: 0.5 }],
    inductor:        [{ id: 'left', name: '+', x: 0, y: 0.5 }, { id: 'right', name: '-', x: 1, y: 0.5 }],
    voltage_source:  [{ id: 'positive', name: '+', x: 0.5, y: 0 }, { id: 'negative', name: '-', x: 0.5, y: 1 }],
    current_source:  [{ id: 'positive', name: '+', x: 0.5, y: 0 }, { id: 'negative', name: '-', x: 0.5, y: 1 }],
    ground:          [{ id: 'top', name: 'GND', x: 0.5, y: 0 }],
    diode:           [{ id: 'anode', name: 'A', x: 0, y: 0.5 }, { id: 'cathode', name: 'K', x: 1, y: 0.5 }],
    led:             [{ id: 'anode', name: 'A', x: 0, y: 0.5 }, { id: 'cathode', name: 'K', x: 1, y: 0.5 }],
    transistor_npn:  [{ id: 'base', name: 'B', x: 0, y: 0.5 }, { id: 'collector', name: 'C', x: 1, y: 0 }, { id: 'emitter', name: 'E', x: 1, y: 1 }],
    transistor_pnp:  [{ id: 'base', name: 'B', x: 0, y: 0.5 }, { id: 'collector', name: 'C', x: 1, y: 0 }, { id: 'emitter', name: 'E', x: 1, y: 1 }],
    op_amp:          [{ id: 'in_pos', name: '+', x: 0, y: 0.3 }, { id: 'in_neg', name: '-', x: 0, y: 0.7 }, { id: 'out', name: 'OUT', x: 1, y: 0.5 }],
    switch:          [{ id: 'left', name: 'A', x: 0, y: 0.5 }, { id: 'right', name: 'B', x: 1, y: 0.5 }],
  };

  const ports = (portMap[type] || []).map(p => ({
    id: p.id,
    componentId: id,
    name: p.name,
    x: p.x,
    y: p.y,
    connected: false,
  }));

  diagram.components.push({
    id,
    type: type as never,
    label,
    x,
    y,
    rotation: 0,
    properties: { label, unit: '', ...props },
    ports,
  });

  return id;
}

function addWire(
  diagram: CircuitDiagram,
  srcId: string,
  srcPort: string,
  tgtId: string,
  tgtPort: string
): void {
  const src = diagram.components.find(c => c.id === srcId);
  const tgt = diagram.components.find(c => c.id === tgtId);
  if (!src || !tgt) return;

  const srcP = src.ports.find(p => p.id === srcPort);
  const tgtP = tgt.ports.find(p => p.id === tgtPort);
  if (!srcP || !tgtP) return;

  // 标记端口已连接
  srcP.connected = true;
  tgtP.connected = true;

  diagram.wires.push({
    id: uuidv4(),
    sourceComponentId: srcId,
    sourcePortId: srcPort,
    targetComponentId: tgtId,
    targetPortId: tgtPort,
    points: [],
  });
}

// ============================================================
// 模板 1: 分压器
// ============================================================
function buildVoltageDivider(): CircuitDiagram {
  const d = mkDiagram('分压器');
  const vs = addComp(d, 'voltage_source', 200, 200, 'V1', { voltage: 12, unit: 'V' });
  const r1 = addComp(d, 'resistor', 360, 140, 'R1', { resistance: 10000, unit: 'Ω' });
  const r2 = addComp(d, 'resistor', 360, 260, 'R2', { resistance: 10000, unit: 'Ω' });
  const gnd = addComp(d, 'ground', 200, 340, 'GND');

  addWire(d, vs, 'positive', r1, 'left');
  addWire(d, r1, 'right', r2, 'left');
  addWire(d, r2, 'right', vs, 'negative');
  addWire(d, vs, 'negative', gnd, 'top');
  return d;
}

// ============================================================
// 模板 2: RC 低通滤波器
// ============================================================
function buildRCLowPass(): CircuitDiagram {
  const d = mkDiagram('RC 低通滤波器');
  const vs = addComp(d, 'voltage_source', 160, 200, 'Vin', { voltage: 5, frequency: 1000, unit: 'V' });
  const r  = addComp(d, 'resistor',       320, 180, 'R1',  { resistance: 10000 });
  const c  = addComp(d, 'capacitor',      460, 220, 'C1',  { capacitance: 1e-7 });
  const gnd1 = addComp(d, 'ground', 160, 340, 'GND');
  const gnd2 = addComp(d, 'ground', 460, 340, 'GND2');

  addWire(d, vs, 'positive', r, 'left');
  addWire(d, r, 'right', c, 'left');
  addWire(d, c, 'right', gnd2, 'top');
  addWire(d, vs, 'negative', gnd1, 'top');
  return d;
}

// ============================================================
// 模板 3: LED 限流电路
// ============================================================
function buildLEDCurrent(): CircuitDiagram {
  const d = mkDiagram('LED 限流电路');
  const vs  = addComp(d, 'voltage_source', 180, 220, 'V1',  { voltage: 5 });
  const r   = addComp(d, 'resistor',       340, 180, 'R1',  { resistance: 220 });
  const led = addComp(d, 'led',            500, 180, 'LED1',{ voltage: 2, current: 0.02 });
  const gnd = addComp(d, 'ground',         180, 360, 'GND');

  addWire(d, vs, 'positive', r, 'left');
  addWire(d, r, 'right', led, 'anode');
  addWire(d, led, 'cathode', vs, 'negative');
  addWire(d, vs, 'negative', gnd, 'top');
  return d;
}

// ============================================================
// 模板 4: NPN 开关驱动
// ============================================================
function buildNPNSwitch(): CircuitDiagram {
  const d  = mkDiagram('NPN 开关驱动');
  const vcc = addComp(d, 'voltage_source', 180, 140, 'VCC',  { voltage: 5 });
  const vin = addComp(d, 'voltage_source', 180, 340, 'Vin',  { voltage: 3.3 });
  const rc  = addComp(d, 'resistor',       360, 120, 'Rc',   { resistance: 1000 });
  const rb  = addComp(d, 'resistor',       280, 280, 'Rb',   { resistance: 10000 });
  const q   = addComp(d, 'transistor_npn', 460, 220, 'Q1');
  const gnd = addComp(d, 'ground',         460, 380, 'GND');

  addWire(d, vcc, 'positive', rc, 'left');
  addWire(d, rc, 'right', q, 'collector');
  addWire(d, vin, 'positive', rb, 'left');
  addWire(d, rb, 'right', q, 'base');
  addWire(d, q, 'emitter', gnd, 'top');
  addWire(d, vcc, 'negative', gnd, 'top');
  addWire(d, vin, 'negative', gnd, 'top');
  return d;
}

// ============================================================
// 模板 5: 半波整流
// ============================================================
function buildHalfWaveRectifier(): CircuitDiagram {
  const d  = mkDiagram('半波整流');
  const vs = addComp(d, 'voltage_source', 160, 220, 'VAC', { voltage: 12, frequency: 50 });
  const d1 = addComp(d, 'diode',          320, 200, 'D1');
  const rl = addComp(d, 'resistor',       500, 220, 'RL',  { resistance: 1000 });
  const cl = addComp(d, 'capacitor',      500, 320, 'C1',  { capacitance: 1e-4 });
  const gnd = addComp(d, 'ground',        160, 360, 'GND');

  addWire(d, vs, 'positive', d1, 'anode');
  addWire(d, d1, 'cathode', rl, 'left');
  addWire(d, rl, 'right', cl, 'left');
  addWire(d, cl, 'right', vs, 'negative');
  addWire(d, vs, 'negative', gnd, 'top');
  return d;
}

// ============================================================
// 模板 6: RC 充放电
// ============================================================
function buildRCCharge(): CircuitDiagram {
  const d  = mkDiagram('RC 充放电');
  const vs = addComp(d, 'voltage_source', 160, 220, 'V1', { voltage: 5 });
  const sw = addComp(d, 'switch',         300, 180, 'SW1');
  const r  = addComp(d, 'resistor',       440, 180, 'R1', { resistance: 10000 });
  const c  = addComp(d, 'capacitor',      560, 220, 'C1', { capacitance: 1e-5 });
  const gnd = addComp(d, 'ground',        160, 360, 'GND');

  addWire(d, vs, 'positive', sw, 'left');
  addWire(d, sw, 'right', r, 'left');
  addWire(d, r, 'right', c, 'left');
  addWire(d, c, 'right', vs, 'negative');
  addWire(d, vs, 'negative', gnd, 'top');
  return d;
}

// ============================================================
// 模板 7: LC 串联谐振
// ============================================================
function buildLCResonance(): CircuitDiagram {
  const d  = mkDiagram('LC 串联谐振');
  const vs = addComp(d, 'voltage_source', 160, 220, 'Vs', { voltage: 1, frequency: 1592 });
  const l  = addComp(d, 'inductor',       320, 180, 'L1', { inductance: 0.01 });
  const c  = addComp(d, 'capacitor',      480, 180, 'C1', { capacitance: 1e-6 });
  const r  = addComp(d, 'resistor',       620, 220, 'R1', { resistance: 10 });
  const gnd = addComp(d, 'ground',        160, 360, 'GND');

  addWire(d, vs, 'positive', l, 'left');
  addWire(d, l, 'right', c, 'left');
  addWire(d, c, 'right', r, 'left');
  addWire(d, r, 'right', vs, 'negative');
  addWire(d, vs, 'negative', gnd, 'top');
  return d;
}

// ============================================================
// 模板 8: 反相放大器（运放）
// ============================================================
function buildInvertingAmp(): CircuitDiagram {
  const d  = mkDiagram('反相放大器');
  const vin = addComp(d, 'voltage_source', 100, 280, 'Vin', { voltage: 1 });
  const rin = addComp(d, 'resistor',       240, 260, 'Rin', { resistance: 10000 });
  const rf  = addComp(d, 'resistor',       400, 160, 'Rf',  { resistance: 100000 });
  const ua  = addComp(d, 'op_amp',         420, 240, 'U1',  { voltage: 15 });
  const gnd1 = addComp(d, 'ground', 100, 400, 'GND');
  const gnd2 = addComp(d, 'ground', 580, 400, 'GND2');

  addWire(d, vin, 'positive', rin, 'left');
  addWire(d, rin, 'right', ua, 'in_neg');
  addWire(d, ua, 'in_pos', gnd2, 'top');
  addWire(d, vin, 'negative', gnd1, 'top');
  // 反馈电阻：从输出连回反相输入（通过 rf）
  addWire(d, rf, 'left', ua, 'in_neg');
  addWire(d, rf, 'right', ua, 'out');
  return d;
}

// ============================================================
// 模板 9: 同相放大器（运放）
// ============================================================
function buildNonInvertingAmp(): CircuitDiagram {
  const d  = mkDiagram('同相放大器');
  const vin = addComp(d, 'voltage_source', 100, 280, 'Vin', { voltage: 1 });
  const r1  = addComp(d, 'resistor',       280, 340, 'R1',  { resistance: 10000 });
  const rf  = addComp(d, 'resistor',       400, 180, 'Rf',  { resistance: 90000 });
  const ua  = addComp(d, 'op_amp',         420, 250, 'U1',  { voltage: 15 });
  const gnd1 = addComp(d, 'ground', 100, 400, 'GND');
  const gnd2 = addComp(d, 'ground', 280, 420, 'GND2');

  addWire(d, vin, 'positive', ua, 'in_pos');
  addWire(d, ua, 'in_neg', r1, 'left');
  addWire(d, r1, 'right', gnd2, 'top');
  addWire(d, rf, 'left', ua, 'in_neg');
  addWire(d, rf, 'right', ua, 'out');
  addWire(d, vin, 'negative', gnd1, 'top');
  return d;
}

// ============================================================
// 模板 10: RL 低通滤波器
// ============================================================
function buildRLLowPass(): CircuitDiagram {
  const d  = mkDiagram('RL 低通滤波器');
  const vs = addComp(d, 'voltage_source', 160, 220, 'Vin', { voltage: 5, frequency: 10000 });
  const l  = addComp(d, 'inductor',       320, 180, 'L1',  { inductance: 0.001 });
  const r  = addComp(d, 'resistor',       480, 220, 'RL',  { resistance: 1000 });
  const gnd1 = addComp(d, 'ground', 160, 360, 'GND');
  const gnd2 = addComp(d, 'ground', 600, 360, 'GND2');

  addWire(d, vs, 'positive', l, 'left');
  addWire(d, l, 'right', r, 'left');
  addWire(d, r, 'right', gnd2, 'top');
  addWire(d, vs, 'negative', gnd1, 'top');
  return d;
}

// ============================================================
// 模板注册表
// ============================================================
export const CIRCUIT_TEMPLATES: CircuitTemplate[] = [
  {
    id: 'voltage_divider',
    name: '分压器',
    description: '两个串联电阻构成分压网络，输出电压为输入电压按阻值比例分配',
    category: 'basic',
    difficulty: 'beginner',
    tags: ['电阻', '直流', '基础'],
    thumbnail: '⚡',
    buildDiagram: buildVoltageDivider,
  },
  {
    id: 'rc_lowpass',
    name: 'RC 低通滤波器',
    description: '电阻和电容组成的一阶低通滤波器，截止频率 fc = 1/(2πRC)',
    category: 'analog',
    difficulty: 'beginner',
    tags: ['RC', '滤波', '电容', '频域'],
    thumbnail: '📡',
    buildDiagram: buildRCLowPass,
  },
  {
    id: 'led_current',
    name: 'LED 限流电路',
    description: '用限流电阻保护 LED，计算公式: R = (VCC - VLED) / ILED',
    category: 'basic',
    difficulty: 'beginner',
    tags: ['LED', '限流', '二极管'],
    thumbnail: '💡',
    buildDiagram: buildLEDCurrent,
  },
  {
    id: 'npn_switch',
    name: 'NPN 开关电路',
    description: 'NPN 三极管工作于饱和/截止区，作为数字开关控制负载',
    category: 'digital',
    difficulty: 'beginner',
    tags: ['三极管', 'NPN', '开关'],
    thumbnail: '🔀',
    buildDiagram: buildNPNSwitch,
  },
  {
    id: 'half_wave_rectifier',
    name: '半波整流',
    description: '单个二极管将交流信号整流为脉动直流，电容滤波平滑输出',
    category: 'power',
    difficulty: 'beginner',
    tags: ['整流', '二极管', '交流', '电容'],
    thumbnail: '🔌',
    buildDiagram: buildHalfWaveRectifier,
  },
  {
    id: 'rc_charge',
    name: 'RC 充放电',
    description: '经典 RC 充电电路，时间常数 τ = RC，演示指数充电曲线',
    category: 'analog',
    difficulty: 'intermediate',
    tags: ['RC', '瞬态', '充电', '时间常数'],
    thumbnail: '⏱',
    buildDiagram: buildRCCharge,
  },
  {
    id: 'lc_resonance',
    name: 'LC 串联谐振',
    description: 'LC 串联谐振电路，谐振频率 f0 = 1/(2π√LC)，此模板预设在谐振频率附近',
    category: 'analog',
    difficulty: 'intermediate',
    tags: ['LC', '谐振', '滤波', '频域'],
    thumbnail: '〰️',
    buildDiagram: buildLCResonance,
  },
  {
    id: 'inverting_amp',
    name: '反相放大器',
    description: '运放反相放大，增益 Av = -Rf/Rin，输出与输入相位相反',
    category: 'analog',
    difficulty: 'intermediate',
    tags: ['运放', '放大', '反相', '增益'],
    thumbnail: '🔊',
    buildDiagram: buildInvertingAmp,
  },
  {
    id: 'noninverting_amp',
    name: '同相放大器',
    description: '运放同相放大，增益 Av = 1 + Rf/R1，输出与输入同相位',
    category: 'analog',
    difficulty: 'intermediate',
    tags: ['运放', '放大', '同相', '增益'],
    thumbnail: '📻',
    buildDiagram: buildNonInvertingAmp,
  },
  {
    id: 'rl_lowpass',
    name: 'RL 低通滤波器',
    description: '电感和电阻组成的一阶低通滤波器，截止频率 fc = R/(2πL)',
    category: 'analog',
    difficulty: 'intermediate',
    tags: ['RL', '电感', '滤波', '频域'],
    thumbnail: '🌀',
    buildDiagram: buildRLLowPass,
  },
];
