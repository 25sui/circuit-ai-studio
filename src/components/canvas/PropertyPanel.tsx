/**
 * 属性编辑面板 - 右侧，编辑选中元件的属性
 */

import React, { useState, useEffect } from 'react';
import { CircuitComponent, CircuitWire, ComponentProperties } from '../../types';
import { COMPONENT_DEFS } from '../../circuit/componentDefs';

interface PropertyPanelProps {
  selectedComponent: CircuitComponent | null;
  selectedWire: CircuitWire | null;
  onUpdateComponent: (id: string, updates: Partial<CircuitComponent>) => void;
  onDeleteComponent: (id: string) => void;
  onDeleteWire: (id: string) => void;
}

interface PropertyField {
  key: string;
  label: string;
  unit: string;
  type: 'number' | 'boolean';
  step?: number;
}

export const PropertyPanel: React.FC<PropertyPanelProps> = ({
  selectedComponent,
  selectedWire,
  onUpdateComponent,
  onDeleteComponent,
  onDeleteWire,
}) => {
  const [localProps, setLocalProps] = useState<ComponentProperties>({});
  const [localLabel, setLocalLabel] = useState('');
  const [localRotation, setLocalRotation] = useState(0);

  useEffect(() => {
    if (selectedComponent) {
      setLocalProps({ ...selectedComponent.properties });
      setLocalLabel(selectedComponent.label);
      setLocalRotation(selectedComponent.rotation);
    }
  }, [selectedComponent]);

  if (!selectedComponent && !selectedWire) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full p-4"
        style={{ width: 200, background: '#fff', borderLeft: '1px solid #e8e8e8', color: '#bbb' }}
      >
        <div style={{ fontSize: 32 }}>⚙️</div>
        <p style={{ fontSize: 12, textAlign: 'center', marginTop: 8 }}>
          选中元件或导线查看属性
        </p>
      </div>
    );
  }

  if (selectedWire) {
    return (
      <div
        className="flex flex-col p-3 gap-3"
        style={{ width: 200, background: '#fff', borderLeft: '1px solid #e8e8e8' }}
      >
        <div style={{ fontWeight: 600, fontSize: 13, color: '#333' }}>导线属性</div>
        <div style={{ fontSize: 12, color: '#666' }}>
          <div>ID: {selectedWire.id.substring(0, 8)}</div>
          <div>源: {selectedWire.sourceComponentId.substring(0, 8)}</div>
          <div>目标: {selectedWire.targetComponentId.substring(0, 8)}</div>
        </div>
        <button
          onClick={() => onDeleteWire(selectedWire.id)}
          style={{
            background: '#fff1f0',
            border: '1px solid #ffa39e',
            color: '#cf1322',
            borderRadius: 4,
            padding: '4px 8px',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          删除导线
        </button>
      </div>
    );
  }

  const comp = selectedComponent!;
  const def = COMPONENT_DEFS[comp.type];

  const handlePropChange = (key: string, rawValue: string) => {
    const trimmed = rawValue.trim();
    // 空值或无效输入时默认为 0，绝不存储空字符串或 NaN（会导致 formatSI 崩溃）
    if (trimmed === '' || trimmed === '-' || trimmed === '.') {
      return; // 用户正在编辑中（如只打了 "-" 或 "."），暂不更新
    }
    const numValue = parseFloat(trimmed);
    if (isNaN(numValue)) return; // 非数字文本，忽略
    const newProps = { ...localProps, [key]: numValue };
    setLocalProps(newProps);
    onUpdateComponent(comp.id, { properties: newProps });
  };

  const handleBoolChange = (key: string, value: boolean) => {
    const newProps = { ...localProps, [key]: value };
    setLocalProps(newProps);
    onUpdateComponent(comp.id, { properties: newProps });
  };

  const handleLabelChange = (val: string) => {
    setLocalLabel(val);
    onUpdateComponent(comp.id, { label: val });
  };

  const handleRotationChange = (delta: number) => {
    const newRot = ((localRotation + delta) % 360 + 360) % 360;
    setLocalRotation(newRot);
    onUpdateComponent(comp.id, { rotation: newRot });
  };

  const getPropertyFields = (): PropertyField[] => {
    const fields: PropertyField[] = [];
    switch (comp.type) {
      // === 无源器件 ===
      case 'resistor':
        fields.push({ key: 'resistance', label: '电阻值', unit: 'Ω', type: 'number', step: 100 });
        break;
      case 'capacitor':
        fields.push({ key: 'capacitance', label: '电容值', unit: 'F', type: 'number', step: 1e-6 });
        break;
      case 'inductor':
        fields.push({ key: 'inductance', label: '电感值', unit: 'H', type: 'number', step: 1e-3 });
        break;
      case 'transformer':
        fields.push({ key: 'turns_ratio', label: '匝数比', unit: '', type: 'number', step: 1 });
        fields.push({ key: 'mutual_inductance', label: '互感', unit: 'H', type: 'number', step: 1e-4 });
        break;

      // === 电源 ===
      case 'voltage_source':
        fields.push({ key: 'voltage', label: 'DC 电压', unit: 'V', type: 'number', step: 1 });
        fields.push({ key: 'frequency', label: '频率', unit: 'Hz', type: 'number', step: 50 });
        fields.push({ key: 'acAmplitude', label: 'AC 幅值', unit: 'V', type: 'number', step: 0.1 });
        fields.push({ key: 'acPhase', label: 'AC 相位', unit: '°', type: 'number', step: 10 });
        break;
      case 'current_source':
        fields.push({ key: 'current', label: '电流', unit: 'A', type: 'number', step: 1e-3 });
        fields.push({ key: 'frequency', label: '频率', unit: 'Hz', type: 'number', step: 50 });
        break;

      // === 受控源 ===
      case 'vcvs':
        fields.push({ key: 'gain', label: '电压增益', unit: 'V/V', type: 'number', step: 1 });
        break;
      case 'ccvs':
        fields.push({ key: 'gain', label: '跨阻增益', unit: 'Ω', type: 'number', step: 10 });
        break;
      case 'vccs':
        fields.push({ key: 'gain', label: '跨导增益', unit: 'S', type: 'number', step: 0.001 });
        break;
      case 'cccs':
        fields.push({ key: 'gain', label: '电流增益', unit: 'A/A', type: 'number', step: 1 });
        break;

      // === 半导体 ===
      case 'led':
      case 'diode':
        fields.push({ key: 'voltage', label: '正向压降', unit: 'V', type: 'number', step: 0.1 });
        break;
      case 'op_amp':
        fields.push({ key: 'voltage', label: '电源电压', unit: 'V', type: 'number', step: 1 });
        break;
      case 'nmos':
        fields.push({ key: 'vth', label: '阈值电压 Vth', unit: 'V', type: 'number', step: 0.1 });
        fields.push({ key: 'kp', label: '跨导参数 Kp', unit: 'A/V²', type: 'number', step: 0.001 });
        break;
      case 'pmos':
        fields.push({ key: 'vth', label: '阈值电压 Vth', unit: 'V', type: 'number', step: -0.1 });
        fields.push({ key: 'kp', label: '跨导参数 Kp', unit: 'A/V²', type: 'number', step: 0.001 });
        break;

      // === 开关/继电器（含布尔属性） ===
      case 'switch':
        fields.push({ key: 'is_closed', label: '触点闭合', unit: '', type: 'boolean' });
        break;
      case 'relay':
        fields.push({ key: 'coil_voltage', label: '线圈电压', unit: 'V', type: 'number', step: 1 });
        fields.push({ key: 'is_closed', label: '触点闭合', unit: '', type: 'boolean' });
        break;
    }
    return fields;
  };

  return (
    <div
      className="flex flex-col p-3 gap-3 overflow-y-auto"
      style={{ width: 200, background: '#fff', borderLeft: '1px solid #e8e8e8' }}
    >
      {/* 标题 */}
      <div style={{ fontWeight: 600, fontSize: 13, color: '#333' }}>
        {def?.label || comp.type} 属性
      </div>

      {/* 标签 */}
      <div>
        <label style={{ fontSize: 11, color: '#666' }}>标签名</label>
        <input
          value={localLabel}
          onChange={e => handleLabelChange(e.target.value)}
          style={{
            width: '100%',
            padding: '4px 6px',
            border: '1px solid #d9d9d9',
            borderRadius: 4,
            fontSize: 12,
            marginTop: 2,
            boxSizing: 'border-box',
          }}
        />
      </div>

      {/* 属性字段 */}
      {getPropertyFields().map(field =>
        field.type === 'boolean' ? (
          <div key={field.key} className="flex items-center justify-between">
            <label style={{ fontSize: 11, color: '#666' }}>{field.label}</label>
            <button
              onClick={() => handleBoolChange(field.key, !(localProps[field.key] as boolean))}
              style={{
                padding: '2px 8px',
                borderRadius: 4,
                border: 'none',
                fontSize: 11,
                cursor: 'pointer',
                background: (localProps[field.key] as boolean) ? '#52c41a' : '#d9d9d9',
                color: (localProps[field.key] as boolean) ? '#fff' : '#666',
                minWidth: 44,
              }}
            >
              {(localProps[field.key] as boolean) ? '闭合' : '断开'}
            </button>
          </div>
        ) : (
          <div key={field.key}>
            <label style={{ fontSize: 11, color: '#666' }}>
              {field.label} ({field.unit})
            </label>
            <input
              type="number"
              value={localProps[field.key] as number ?? 0}
              step={field.step}
              onChange={e => handlePropChange(field.key, e.target.value)}
              style={{
                width: '100%',
                padding: '4px 6px',
                border: '1px solid #d9d9d9',
                borderRadius: 4,
                fontSize: 12,
                marginTop: 2,
                boxSizing: 'border-box',
              }}
            />
          </div>
        )
      )}

      {/* 旋转 */}
      <div>
        <label style={{ fontSize: 11, color: '#666' }}>旋转: {localRotation}°</label>
        <div className="flex gap-1 mt-1">
          <button onClick={() => handleRotationChange(-90)} style={btnStyle}>↺ 90°</button>
          <button onClick={() => handleRotationChange(90)} style={btnStyle}>↻ 90°</button>
        </div>
      </div>

      {/* 位置 */}
      <div style={{ fontSize: 11, color: '#999' }}>
        位置: ({comp.x}, {comp.y})
      </div>

      {/* 删除 */}
      <button
        onClick={() => onDeleteComponent(comp.id)}
        style={{
          background: '#fff1f0',
          border: '1px solid #ffa39e',
          color: '#cf1322',
          borderRadius: 4,
          padding: '5px 8px',
          fontSize: 12,
          cursor: 'pointer',
          marginTop: 'auto',
        }}
      >
        删除元件
      </button>
    </div>
  );
};

const btnStyle: React.CSSProperties = {
  flex: 1,
  padding: '4px 0',
  background: '#f5f5f5',
  border: '1px solid #d9d9d9',
  borderRadius: 4,
  fontSize: 11,
  cursor: 'pointer',
};
