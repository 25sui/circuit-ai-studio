/**
 * 组件面板 - 左侧可拖拽的元器件库
 */

import React, { useState } from 'react';
import { ComponentType } from '../../types';
import { COMPONENT_CATEGORIES, COMPONENT_DEFS } from '../../circuit/componentDefs';
import { ComponentIcon } from './CircuitSymbol';

interface ComponentPaletteProps {
  onAddComponent: (type: ComponentType) => void;
}

export const ComponentPalette: React.FC<ComponentPaletteProps> = ({ onAddComponent }) => {
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set(['passive', 'source', 'semiconductor'])
  );

  const toggleCategory = (cat: string) => {
    setExpandedCategories(prev => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const handleDragStart = (e: React.DragEvent, type: ComponentType) => {
    e.dataTransfer.setData('component-type', type);
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <div
      className="flex flex-col h-full overflow-y-auto"
      style={{
        width: 200,
        background: '#fff',
        borderRight: '1px solid #e8e8e8',
        padding: '8px 0',
      }}
    >
      <div className="px-3 pb-2" style={{ borderBottom: '1px solid #f0f0f0' }}>
        <p style={{ fontSize: 11, color: '#999', margin: 0 }}>
          拖拽到画布 或 点击添加
        </p>
      </div>

      {Object.entries(COMPONENT_CATEGORIES).map(([catKey, category]) => (
        <div key={catKey}>
          {/* 分类标题 */}
          <div
            className="flex items-center px-3 py-2 cursor-pointer"
            style={{
              background: '#fafafa',
              borderBottom: '1px solid #f0f0f0',
              fontSize: 12,
              fontWeight: 600,
              color: '#555',
            }}
            onClick={() => toggleCategory(catKey)}
          >
            <span style={{ marginRight: 6, fontSize: 10 }}>
              {expandedCategories.has(catKey) ? '▼' : '▶'}
            </span>
            {category.label}
          </div>

          {/* 组件列表 */}
          {expandedCategories.has(catKey) && (
            <div className="grid grid-cols-2 gap-1 p-2">
              {category.components.map(type => {
                const def = COMPONENT_DEFS[type];
                return (
                  <div
                    key={type}
                    draggable
                    onDragStart={e => handleDragStart(e, type)}
                    onClick={() => onAddComponent(type)}
                    className="flex flex-col items-center justify-center p-2 rounded cursor-pointer"
                    style={{
                      background: '#f9f9f9',
                      border: '1px solid #e8e8e8',
                      transition: 'all 0.15s',
                      minHeight: 64,
                      userSelect: 'none',
                    }}
                    onMouseEnter={e => {
                      (e.currentTarget as HTMLElement).style.background = '#e8f4fd';
                      (e.currentTarget as HTMLElement).style.borderColor = '#91d5ff';
                    }}
                    onMouseLeave={e => {
                      (e.currentTarget as HTMLElement).style.background = '#f9f9f9';
                      (e.currentTarget as HTMLElement).style.borderColor = '#e8e8e8';
                    }}
                    title={def.description}
                  >
                    <ComponentIcon type={type} size={40} />
                    <span style={{ fontSize: 10, color: '#666', marginTop: 2, textAlign: 'center' }}>
                      {def.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
