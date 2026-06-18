/**
 * 主电路画布组件
 * 支持拖拽放置、连线、缩放、平移
 */

import React, { useRef, useState, useCallback, useEffect, forwardRef, useImperativeHandle } from 'react';
import { CircuitComponent, CircuitWire, ComponentType, Port } from '../../types';
import { COMPONENT_DEFS } from '../../circuit/componentDefs';
import { CircuitSymbol } from './CircuitSymbol';

interface CircuitCanvasProps {
  components: CircuitComponent[];
  wires: CircuitWire[];
  selectedId: string | null;
  errorComponentIds?: string[];
  onSelectComponent: (id: string | null) => void;
  onMoveComponent: (id: string, x: number, y: number) => void;
  onAddComponent: (type: ComponentType, x: number, y: number) => void;
  onAddWire: (wire: Omit<CircuitWire, 'id'>) => void;
  onDeleteComponent: (id: string) => void;
  onDeleteWire: (id: string) => void;
}

interface DragState {
  isDragging: boolean;
  componentId: string | null;
  offsetX: number;
  offsetY: number;
}

interface WireState {
  isDrawing: boolean;
  sourceComponentId: string | null;
  sourcePortId: string | null;
  currentX: number;
  currentY: number;
}

interface ViewState {
  scale: number;
  offsetX: number;
  offsetY: number;
  isPanning: boolean;
  panStartX: number;
  panStartY: number;
}

const GRID_SIZE = 20;

export const CircuitCanvas = forwardRef<SVGSVGElement, CircuitCanvasProps>(function CircuitCanvas({
  components,
  wires,
  selectedId,
  errorComponentIds = [],
  onSelectComponent,
  onMoveComponent,
  onAddComponent,
  onAddWire,
  onDeleteComponent,
  onDeleteWire,
}, forwardedRef) {
  const internalRef = useRef<SVGSVGElement>(null);
  // 通过 useImperativeHandle 将内部 SVG 元素暴露给外部 forwardedRef
  useImperativeHandle(forwardedRef, () => internalRef.current as SVGSVGElement);
  // 组件内部统一使用 internalRef
  const canvasRef = internalRef;
  const [drag, setDrag] = useState<DragState>({
    isDragging: false,
    componentId: null,
    offsetX: 0,
    offsetY: 0,
  });
  const [wireState, setWireState] = useState<WireState>({
    isDrawing: false,
    sourceComponentId: null,
    sourcePortId: null,
    currentX: 0,
    currentY: 0,
  });
  const [view, setView] = useState<ViewState>({
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    isPanning: false,
    panStartX: 0,
    panStartY: 0,
  });

  // 将屏幕坐标转换为画布坐标
  const screenToCanvas = useCallback(
    (sx: number, sy: number) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return { x: sx, y: sy };
      const cx = (sx - rect.left - view.offsetX) / view.scale;
      const cy = (sy - rect.top - view.offsetY) / view.scale;
      return { x: cx, y: cy };
    },
    [view]
  );

  // 对齐到网格
  const snapToGrid = (v: number) => Math.round(v / GRID_SIZE) * GRID_SIZE;

  // 获取端口的绝对坐标（考虑元件旋转）
  const getPortAbsPos = useCallback(
    (componentId: string, portId: string) => {
      const comp = components.find(c => c.id === componentId);
      if (!comp) return { x: 0, y: 0 };
      const def = COMPONENT_DEFS[comp.type];
      const port = def?.ports.find(p => p.id === portId);
      if (!port) return { x: comp.x, y: comp.y };

      // 端口在元件局部坐标系中的位置
      const px = port.x * def.width;
      const py = port.y * def.height;

      // 元件中心（旋转锚点，与 SVG transform 一致）
      const cx = def.width / 2;
      const cy = def.height / 2;

      // 应用旋转变换（与 rotate(comp.rotation, cx, cy) 对应）
      let rotX = px;
      let rotY = py;
      if (comp.rotation !== undefined && comp.rotation !== 0) {
        const rad = (comp.rotation * Math.PI) / 180;
        const dx = px - cx;
        const dy = py - cy;
        rotX = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
        rotY = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
      }

      return {
        x: comp.x + rotX,
        y: comp.y + rotY,
      };
    },
    [components]
  );

  // 处理拖放区域的 dragover
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  // 处理从组件库拖入
  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const type = e.dataTransfer.getData('component-type') as ComponentType;
      if (!type) return;
      const { x, y } = screenToCanvas(e.clientX, e.clientY);
      onAddComponent(type, snapToGrid(x), snapToGrid(y));
    },
    [screenToCanvas, onAddComponent]
  );

  // 处理组件拖拽开始
  const handleComponentMouseDown = useCallback(
    (e: React.MouseEvent, componentId: string) => {
      e.stopPropagation();
      if (e.button !== 0) return;

      if (wireState.isDrawing) return;

      const comp = components.find(c => c.id === componentId);
      if (!comp) return;

      const { x, y } = screenToCanvas(e.clientX, e.clientY);
      onSelectComponent(componentId);
      setDrag({
        isDragging: true,
        componentId,
        offsetX: x - comp.x,
        offsetY: y - comp.y,
      });
    },
    [wireState.isDrawing, components, screenToCanvas, onSelectComponent]
  );

  // 处理端口点击（开始/结束连线）
  const handlePortClick = useCallback(
    (e: React.MouseEvent, componentId: string, portId: string) => {
      e.stopPropagation();

      if (!wireState.isDrawing) {
        const pos = getPortAbsPos(componentId, portId);
        setWireState({
          isDrawing: true,
          sourceComponentId: componentId,
          sourcePortId: portId,
          currentX: pos.x,
          currentY: pos.y,
        });
      } else {
        // 完成连线
        if (
          wireState.sourceComponentId &&
          wireState.sourcePortId &&
          !(wireState.sourceComponentId === componentId && wireState.sourcePortId === portId)
        ) {
          onAddWire({
            sourceComponentId: wireState.sourceComponentId,
            sourcePortId: wireState.sourcePortId,
            targetComponentId: componentId,
            targetPortId: portId,
            points: [],
          });
        }
        setWireState({
          isDrawing: false,
          sourceComponentId: null,
          sourcePortId: null,
          currentX: 0,
          currentY: 0,
        });
      }
    },
    [wireState, getPortAbsPos, onAddWire]
  );

  // 处理鼠标移动
  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const { x, y } = screenToCanvas(e.clientX, e.clientY);

      if (drag.isDragging && drag.componentId) {
        const newX = snapToGrid(x - drag.offsetX);
        const newY = snapToGrid(y - drag.offsetY);
        onMoveComponent(drag.componentId, newX, newY);
      }

      if (wireState.isDrawing) {
        setWireState(prev => ({ ...prev, currentX: x, currentY: y }));
      }

      if (view.isPanning) {
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return;
        const dx = e.clientX - view.panStartX;
        const dy = e.clientY - view.panStartY;
        setView(prev => ({
          ...prev,
          offsetX: prev.offsetX + dx,
          offsetY: prev.offsetY + dy,
          panStartX: e.clientX,
          panStartY: e.clientY,
        }));
      }
    },
    [drag, wireState.isDrawing, view, screenToCanvas, onMoveComponent]
  );

  // 处理鼠标释放
  const handleMouseUp = useCallback(() => {
    setDrag(prev => ({ ...prev, isDragging: false, componentId: null }));
    setView(prev => ({ ...prev, isPanning: false }));
  }, []);

  // 处理右键平移
  const handleMouseDownCanvas = useCallback(
    (e: React.MouseEvent) => {
      if (e.button === 1 || (e.button === 0 && e.altKey)) {
        e.preventDefault();
        setView(prev => ({
          ...prev,
          isPanning: true,
          panStartX: e.clientX,
          panStartY: e.clientY,
        }));
      } else if (e.button === 0) {
        // 取消选中
        if (!wireState.isDrawing) {
          onSelectComponent(null);
        } else {
          // 取消连线
          setWireState({
            isDrawing: false,
            sourceComponentId: null,
            sourcePortId: null,
            currentX: 0,
            currentY: 0,
          });
        }
      }
    },
    [wireState.isDrawing, onSelectComponent]
  );

  // 处理滚轮缩放
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    setView(prev => {
      const newScale = Math.max(0.2, Math.min(5, prev.scale * delta));
      const scaleChange = newScale / prev.scale;
      return {
        ...prev,
        scale: newScale,
        offsetX: mouseX - scaleChange * (mouseX - prev.offsetX),
        offsetY: mouseY - scaleChange * (mouseY - prev.offsetY),
      };
    });
  }, []);

  // 键盘删除 — 仅在非文本输入状态下生效
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 如果焦点在文本输入框内，不拦截删除键（让输入框正常处理字符删除）
      const target = e.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      ) {
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        const isWire = wires.some(w => w.id === selectedId);
        if (isWire) {
          onDeleteWire(selectedId);
        } else {
          onDeleteComponent(selectedId);
        }
        onSelectComponent(null);
      }
      if (e.key === 'Escape' && wireState.isDrawing) {
        setWireState({
          isDrawing: false,
          sourceComponentId: null,
          sourcePortId: null,
          currentX: 0,
          currentY: 0,
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedId, wireState.isDrawing, wires, onDeleteWire, onDeleteComponent, onSelectComponent]);

  const transform = `translate(${view.offsetX},${view.offsetY}) scale(${view.scale})`;

  return (
    <svg
      ref={canvasRef}
      className="w-full h-full"
      style={{
        background: '#f8f9fa',
        cursor: view.isPanning ? 'grabbing' : wireState.isDrawing ? 'crosshair' : 'default',
        userSelect: 'none',
      }}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseDown={handleMouseDownCanvas}
      onWheel={handleWheel}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <defs>
        {/* 网格图案 */}
        <pattern
          id="grid-small"
          width={GRID_SIZE * view.scale}
          height={GRID_SIZE * view.scale}
          patternUnits="userSpaceOnUse"
          x={view.offsetX % (GRID_SIZE * view.scale)}
          y={view.offsetY % (GRID_SIZE * view.scale)}
        >
          <circle cx={0} cy={0} r={0.7} fill="#ccc" />
        </pattern>
      </defs>

      {/* 网格背景 */}
      <rect width="100%" height="100%" fill="url(#grid-small)" />

      {/* 主变换组 */}
      <g transform={transform}>
        {/* 渲染导线 */}
        {wires.map(wire => {
          const srcPos = getPortAbsPos(wire.sourceComponentId, wire.sourcePortId);
          const tgtPos = getPortAbsPos(wire.targetComponentId, wire.targetPortId);
          const isSelected = wire.id === selectedId;

          return (
            <g key={wire.id}>
              <line
                x1={srcPos.x}
                y1={srcPos.y}
                x2={tgtPos.x}
                y2={tgtPos.y}
                stroke={isSelected ? '#2196F3' : '#2c3e50'}
                strokeWidth={isSelected ? 3 : 2}
                strokeLinecap="round"
                style={{ cursor: 'pointer' }}
                onClick={e => {
                  e.stopPropagation();
                  onSelectComponent(wire.id);
                }}
              />
              {/* 中点删除按钮（选中时显示） */}
              {isSelected && (
                <g
                  transform={`translate(${(srcPos.x + tgtPos.x) / 2}, ${(srcPos.y + tgtPos.y) / 2})`}
                  style={{ cursor: 'pointer' }}
                  onClick={e => {
                    e.stopPropagation();
                    onDeleteWire(wire.id);
                    onSelectComponent(null);
                  }}
                >
                  <circle r={8} fill="#e74c3c" />
                  <text textAnchor="middle" dy="0.35em" fontSize="12" fill="white">×</text>
                </g>
              )}
            </g>
          );
        })}

        {/* 正在绘制中的导线 */}
        {wireState.isDrawing && wireState.sourceComponentId && wireState.sourcePortId && (
          <line
            x1={getPortAbsPos(wireState.sourceComponentId, wireState.sourcePortId).x}
            y1={getPortAbsPos(wireState.sourceComponentId, wireState.sourcePortId).y}
            x2={wireState.currentX}
            y2={wireState.currentY}
            stroke="#2196F3"
            strokeWidth={2}
            strokeDasharray="6,3"
            strokeLinecap="round"
          />
        )}

        {/* 渲染组件 */}
        {components.map(comp => {
          const def = COMPONENT_DEFS[comp.type];
          if (!def) return null;
          const isSelected = comp.id === selectedId;
          const hasError = errorComponentIds.includes(comp.id);

          return (
            <g
              key={comp.id}
              transform={`translate(${comp.x},${comp.y}) rotate(${comp.rotation}, ${def.width / 2}, ${def.height / 2})`}
              style={{ cursor: drag.isDragging && drag.componentId === comp.id ? 'grabbing' : 'grab' }}
              onMouseDown={e => handleComponentMouseDown(e, comp.id)}
            >
              {/* 组件符号 */}
              <foreignObject
                x={0}
                y={0}
                width={def.width}
                height={def.height + 20}
                style={{ pointerEvents: 'none', overflow: 'visible' }}
              >
                <CircuitSymbol
                  type={comp.type}
                  selected={isSelected}
                  error={hasError}
                  label={comp.label}
                  value={getDisplayValue(comp)}
                  rotation={comp.rotation || 0}
                  properties={comp.properties}
                />
              </foreignObject>

              {/* 端口（可点击连线） */}
              {def.ports.map(port => {
                const px = port.x * def.width;
                const py = port.y * def.height;
                const isSourcePort =
                  wireState.isDrawing &&
                  wireState.sourceComponentId === comp.id &&
                  wireState.sourcePortId === port.id;

                return (
                  <g
                    key={port.id}
                    transform={`translate(${px},${py})`}
                    style={{ cursor: 'crosshair' }}
                    onClick={e => handlePortClick(e, comp.id, port.id)}
                  >
                    <circle
                      r={6}
                      fill={isSourcePort ? '#2196F3' : 'transparent'}
                      stroke={wireState.isDrawing ? '#2196F3' : 'transparent'}
                      strokeWidth={1.5}
                      opacity={wireState.isDrawing ? 0.7 : 0}
                      className="hover-port"
                    />
                    <circle r={3} fill="transparent" />
                  </g>
                );
              })}
            </g>
          );
        })}
      </g>

      {/* 工具提示：连线模式 */}
      {wireState.isDrawing && (
        <g>
          <rect x={8} y={8} width={180} height={28} rx={4} fill="rgba(33,150,243,0.9)" />
          <text x={98} y={26} textAnchor="middle" fontSize={12} fill="white">
            点击目标端口完成连线 · ESC 取消
          </text>
        </g>
      )}

      {/* 缩放显示 */}
      <text
        x={8}
        y="calc(100% - 10px)"
        fontSize={11}
        fill="#999"
        style={{ userSelect: 'none' }}
      >
        {Math.round(view.scale * 100)}%
      </text>
    </svg>
  );
});

function getDisplayValue(comp: CircuitComponent): string {
  const p = comp.properties;
  if (p.resistance !== undefined && p.resistance !== '') return formatSI(p.resistance, 'Ω');
  if (p.capacitance !== undefined && p.capacitance !== '') return formatSI(p.capacitance, 'F');
  if (p.inductance !== undefined && p.inductance !== '') return formatSI(p.inductance, 'H');
  if (p.voltage !== undefined && p.voltage !== '') return formatSI(p.voltage, 'V');
  if (p.current !== undefined && p.current !== '') return formatSI(p.current, 'A');
  return '';
}

function formatSI(value: number | string | undefined | null, unit: string): string {
  const n = Number(value);
  // 防御：NaN / Infinity / 非数字一律显示为 0
  if (!isFinite(n)) return `0${unit}`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}G${unit}`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M${unit}`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k${unit}`;
  if (n >= 1) return `${n.toFixed(2)}${unit}`;
  if (n >= 1e-3) return `${(n * 1e3).toFixed(1)}m${unit}`;
  if (n >= 1e-6) return `${(n * 1e6).toFixed(1)}μ${unit}`;
  if (n >= 1e-9) return `${(n * 1e9).toFixed(1)}n${unit}`;
  return `${n.toExponential(2)}${unit}`;
}
