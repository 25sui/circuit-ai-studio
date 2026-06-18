/**
 * 电路符号渲染组件
 * 使用 SVG 渲染各类电子元器件
 */

import React from 'react';
import { ComponentType, ComponentProperties } from '../../types';
import { COMPONENT_DEFS } from '../../circuit/componentDefs';

interface CircuitSymbolProps {
  type: ComponentType;
  width?: number;
  height?: number;
  selected?: boolean;
  error?: boolean;
  label?: string;
  value?: string;
  rotation?: number;
  properties?: ComponentProperties;
}

export const CircuitSymbol: React.FC<CircuitSymbolProps> = ({
  type,
  width,
  height,
  selected = false,
  error = false,
  label,
  value,
  rotation = 0,
  properties,
}) => {
  const def = COMPONENT_DEFS[type];
  if (!def) return null;

  const w = width || def.width;
  const h = height || def.height;
  const color = error ? '#e74c3c' : selected ? '#2196F3' : def.color;

  // 动态选择 SVG path（如开关的断开/闭合）
  const pathD = (def.svgPathClosed && properties?.is_closed)
    ? def.svgPathClosed
    : def.svgPath;

  return (
    <svg
      width={w}
      height={h + 20}
      viewBox={`0 0 ${def.width} ${def.height + 20}`}
      style={{ overflow: 'visible' }}
    >
      {/* 选中高亮 */}
      {selected && (
        <rect
          x={-4}
          y={-4}
          width={def.width + 8}
          height={def.height + 8}
          rx={4}
          fill="none"
          stroke="#2196F3"
          strokeWidth={2}
          strokeDasharray="4,2"
          opacity={0.8}
        />
      )}

      {/* 元件符号 */}
      <path
        d={pathD}
        fill="none"
        stroke={color}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* 端口标记 */}
      {def.ports.map(port => (
        <circle
          key={port.id}
          cx={port.x * def.width}
          cy={port.y * def.height}
          r={3}
          fill="white"
          stroke={color}
          strokeWidth={1.5}
        />
      ))}

      {/* 标签和值 — 始终保持水平（反向补偿元件旋转） */}
      <text
        x={def.width / 2}
        y={def.height + 14}
        textAnchor="middle"
        fontSize={10}
        fill={color}
        fontFamily="monospace"
        fontWeight="500"
        transform={rotation !== 0 ? `rotate(${-rotation}, ${def.width / 2}, ${def.height + 14})` : undefined}
      >
        {label || def.defaultProperties.label}
        {value ? ` ${value}` : ''}
      </text>
    </svg>
  );
};

/**
 * 用于拖拽面板的小图标
 */
export const ComponentIcon: React.FC<{ type: ComponentType; size?: number; properties?: ComponentProperties }> = ({
  type,
  size = 48,
  properties,
}) => {
  const def = COMPONENT_DEFS[type];
  if (!def) return null;

  const scale = size / Math.max(def.width, def.height);
  const pathD = (def.svgPathClosed && properties?.is_closed)
    ? def.svgPathClosed
    : def.svgPath;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`-5 -5 ${def.width + 10} ${def.height + 10}`}
    >
      <path
        d={pathD}
        fill="none"
        stroke={def.color}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
