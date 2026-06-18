/**
 * AC/瞬态仿真引擎测试
 */
import { describe, it, expect } from 'vitest';
import { simulateAC, simulateTransient } from '../circuit/acSimulator';
import { CircuitDiagram, CircuitWire } from '../types';
import { COMPONENT_DEFS } from '../circuit/componentDefs';
import type { CircuitComponent } from '../types';

function mk(id: string, type: string, props?: Record<string, unknown>): CircuitComponent {
  const def = COMPONENT_DEFS[type];
  return {
    id, type: type as any,
    label: (def?.defaultProperties.label as string) ?? type,
    x: 0, y: 0, rotation: 0,
    properties: { ...def?.defaultProperties, ...props },
    ports: (def?.ports ?? []).map(p => ({
      id: p.id, componentId: id, name: p.name, x: p.x, y: p.y, connected: false,
    })),
  };
}

function wire(from: string, fp: string, to: string, tp: string): CircuitWire {
  return { id: `w_${from}_${fp}_${to}_${tp}`, sourceComponentId: from, sourcePortId: fp, targetComponentId: to, targetPortId: tp };
}

function makeRC(): CircuitDiagram {
  const v = mk('v', 'voltage_source', { voltage: 5, frequency: 1000, acAmplitude: 1, acPhase: 0 });
  const r = mk('r', 'resistor', { resistance: 1000 });
  const c = mk('c', 'capacitor', { capacitance: 1e-6 });
  const g = mk('g', 'ground');
  const wires = [
    wire('v','positive','r','left'),
    wire('r','right','c','left'),
    wire('c','right','v','negative'),
    wire('v','negative','g','top'),
  ];
  return { id:'rc', name:'RC LPF', components:[v,r,c,g], wires, createdAt:new Date(), updatedAt:new Date() };
}

describe('simulateAC — RC 低通滤波器', () => {
  it('AC 分析成功运行并返回数据', () => {
    const diagram = makeRC();
    const result = simulateAC(diagram);
    expect(result.success).toBe(true);
    expect(result.acData).toBeDefined();
    expect(result.acData!.length).toBeGreaterThan(0);
  });

  it('低频增益 ≈ 0 dB', () => {
    const diagram = makeRC();
    const result = simulateAC(diagram);
    expect(result.success).toBe(true);
    const low = result.acData!.filter(d => d.frequency < 100);
    if (low.length > 0) {
      const avgGain = low.reduce((s, d) => s + d.magnitude, 0) / low.length;
      expect(avgGain).toBeGreaterThan(-5);
    }
  });
});

describe('simulateTransient — 瞬态分析', () => {
  it('RC 电路瞬态分析成功运行', () => {
    const diagram = makeRC();
    const result = simulateTransient(diagram, 0.005, 0.0001);
    expect(result.success).toBe(true);
    expect(result.transientData).toBeDefined();
    expect(result.transientData!.length).toBeGreaterThan(2);
  });

  it('纯电阻 DC 电路瞬态分析成功', () => {
    const v = mk('v', 'voltage_source', { voltage: 5 });
    const r = mk('r', 'resistor', { resistance: 1000 });
    const g = mk('g', 'ground');
    const wires = [
      wire('v','positive','r','left'),
      wire('r','right','v','negative'),
      wire('v','negative','g','top'),
    ];
    const d: CircuitDiagram = { id:'dc', name:'DC', components:[v,r,g], wires, createdAt:new Date(), updatedAt:new Date() };
    const result = simulateTransient(d, 0.001, 0.0001);
    expect(result.success).toBe(true);
    expect(result.transientData!.length).toBeGreaterThanOrEqual(2);
  });
});
