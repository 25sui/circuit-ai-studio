/**
 * AI 连线功能测试
 * 验证 applyAIActions 中 add_component + add_wire 的 ref 映射和连线逻辑
 */

import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCircuit } from '../hooks/useCircuit';

describe('AI Wire Actions', () => {
  it('add_component with ref + add_wire 应正确建立连线', () => {
    const { result } = renderHook(() => useCircuit());

    act(() => {
      result.current.applyAIActions([
        {
          type: 'add_component',
          label: 'V1',
          payload: { ref: 'V1', componentType: 'voltage_source', x: 100, y: 100, properties: { voltage: 5 } },
        },
        {
          type: 'add_component',
          label: 'R1',
          payload: { ref: 'R1', componentType: 'resistor', x: 250, y: 100, properties: { resistance: 1000 } },
        },
        {
          type: 'add_component',
          label: 'GND',
          payload: { ref: 'GND1', componentType: 'ground', x: 250, y: 250 },
        },
        {
          type: 'add_wire',
          label: 'V1+ → R1左',
          payload: { fromRef: 'V1', fromPort: 'positive', toRef: 'R1', toPort: 'left' },
        },
        {
          type: 'add_wire',
          label: 'R1右 → GND',
          payload: { fromRef: 'R1', fromPort: 'right', toRef: 'GND1', toPort: 'top' },
        },
      ]);
    });

    const { diagram } = result.current;
    expect(diagram.components).toHaveLength(3);
    expect(diagram.wires).toHaveLength(2);

    // 验证导线端点
    const v1 = diagram.components.find(c => c.type === 'voltage_source')!;
    const r1 = diagram.components.find(c => c.type === 'resistor')!;
    const gnd = diagram.components.find(c => c.type === 'ground')!;

    const wire1 = diagram.wires.find(
      w => w.sourceComponentId === v1.id && w.targetComponentId === r1.id
    );
    expect(wire1).toBeDefined();
    expect(wire1!.sourcePortId).toBe('positive');
    expect(wire1!.targetPortId).toBe('left');

    const wire2 = diagram.wires.find(
      w => w.sourceComponentId === r1.id && w.targetComponentId === gnd.id
    );
    expect(wire2).toBeDefined();
    expect(wire2!.sourcePortId).toBe('right');
    expect(wire2!.targetPortId).toBe('top');
  });

  it('add_wire 引用不存在的 ref 应跳过并警告', () => {
    const { result } = renderHook(() => useCircuit());

    act(() => {
      result.current.applyAIActions([
        {
          type: 'add_component',
          label: 'R1',
          payload: { ref: 'R1', componentType: 'resistor', x: 100, y: 100 },
        },
        {
          type: 'add_wire',
          label: '应该失败',
          payload: { fromRef: 'R1', fromPort: 'left', toRef: 'MISSING', toPort: 'right' },
        },
      ]);
    });

    expect(result.current.diagram.wires).toHaveLength(0);
  });

  it('add_wire 重复连线应跳过', () => {
    const { result } = renderHook(() => useCircuit());

    act(() => {
      result.current.applyAIActions([
        {
          type: 'add_component',
          label: 'R1',
          payload: { ref: 'R1', componentType: 'resistor', x: 100, y: 100 },
        },
        {
          type: 'add_component',
          label: 'R2',
          payload: { ref: 'R2', componentType: 'resistor', x: 250, y: 100 },
        },
        {
          type: 'add_wire',
          payload: { fromRef: 'R1', fromPort: 'right', toRef: 'R2', toPort: 'left' },
        },
        {
          type: 'add_wire',
          payload: { fromRef: 'R1', fromPort: 'right', toRef: 'R2', toPort: 'left' },
        },
      ]);
    });

    expect(result.current.diagram.wires).toHaveLength(1);
  });

  it('无 ref 的 add_component 仍正常工作（向后兼容）', () => {
    const { result } = renderHook(() => useCircuit());

    act(() => {
      result.current.applyAIActions([
        {
          type: 'add_component',
          label: '电阻',
          payload: { componentType: 'resistor', x: 100, y: 100, properties: { resistance: 470 } },
        },
      ]);
    });

    expect(result.current.diagram.components).toHaveLength(1);
    expect(result.current.diagram.components[0].type).toBe('resistor');
    expect(result.current.diagram.components[0].properties.resistance).toBe(470);
  });

  it('clear_all 应清空画布', () => {
    const { result } = renderHook(() => useCircuit());

    act(() => {
      result.current.applyAIActions([
        { type: 'add_component', payload: { ref: 'R1', componentType: 'resistor', x: 100, y: 100 } },
        { type: 'clear_all' },
      ]);
    });

    expect(result.current.diagram.components).toHaveLength(0);
  });
});
