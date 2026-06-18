/**
 * useCircuit Hook
 * 管理整个电路图的状态：组件、导线、仿真、导入导出
 */

import { useState, useCallback, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import {
  CircuitDiagram,
  CircuitComponent,
  CircuitWire,
  ComponentType,
  SimulationResult,
  AIAnalysisResult,
} from '../types';
import { COMPONENT_DEFS } from '../circuit/componentDefs';
import { simulateDC, analyzeCircuit } from '../circuit/simulator';
import { simulateAC, simulateTransient } from '../circuit/acSimulator';
import { CircuitTemplate } from '../circuit/templates';

const createEmptyDiagram = (): CircuitDiagram => ({
  id: uuidv4(),
  name: '新建电路',
  components: [],
  wires: [],
  createdAt: new Date(),
  updatedAt: new Date(),
});

export function useCircuit() {
  const [diagram, setDiagram] = useState<CircuitDiagram>(createEmptyDiagram);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [simulationResult, setSimulationResult] = useState<SimulationResult | null>(null);
  const [analysisResult, setAnalysisResult] = useState<AIAnalysisResult | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  // 撤销历史
  const historyRef = useRef<CircuitDiagram[]>([]);
  const historyIdx = useRef(-1);

  // SVG 画布 ref（用于 PNG/SVG 导出）
  const svgRef = useRef<SVGSVGElement>(null);

  // AI ref 映射持久化（跨 applyAIActions 调用保持 ref→componentId 映射）
  const aiRefMapRef = useRef<Map<string, string>>(new Map());

  const pushHistory = useCallback((newDiagram: CircuitDiagram) => {
    historyRef.current = historyRef.current.slice(0, historyIdx.current + 1);
    historyRef.current.push(newDiagram);
    historyIdx.current = historyRef.current.length - 1;
  }, []);

  const updateDiagram = useCallback(
    (updater: (d: CircuitDiagram) => CircuitDiagram, skipHistory = false) => {
      setDiagram(prev => {
        const next = { ...updater(prev), updatedAt: new Date() };
        if (!skipHistory) pushHistory(next);
        return next;
      });
    },
    [pushHistory]
  );

  // 添加组件
  const addComponent = useCallback(
    (type: ComponentType, x: number, y: number) => {
      const def = COMPONENT_DEFS[type];
      if (!def) return;

      const newComp: CircuitComponent = {
        id: uuidv4(),
        type,
        label: `${def.defaultProperties.label || type}${Date.now() % 1000}`,
        x,
        y,
        rotation: 0,
        properties: { ...def.defaultProperties },
        ports: def.ports.map(p => ({
          id: p.id,
          componentId: '',
          name: p.name,
          x: p.x,
          y: p.y,
          connected: false,
        })),
      };

      // 修正端口的 componentId
      newComp.ports = newComp.ports.map(p => ({ ...p, componentId: newComp.id }));

      updateDiagram(d => ({
        ...d,
        components: [...d.components, newComp],
      }));
    },
    [updateDiagram]
  );

  // 移动组件
  const moveComponent = useCallback(
    (id: string, x: number, y: number) => {
      updateDiagram(
        d => ({
          ...d,
          components: d.components.map(c => (c.id === id ? { ...c, x, y } : c)),
        }),
        true // 不记录历史（移动过程中）
      );
    },
    [updateDiagram]
  );

  // 更新组件属性
  const updateComponent = useCallback(
    (id: string, updates: Partial<CircuitComponent>) => {
      updateDiagram(d => ({
        ...d,
        components: d.components.map(c => (c.id === id ? { ...c, ...updates } : c)),
      }));
    },
    [updateDiagram]
  );

  // 删除组件（及相关导线）
  const deleteComponent = useCallback(
    (id: string) => {
      updateDiagram(d => ({
        ...d,
        components: d.components.filter(c => c.id !== id),
        wires: d.wires.filter(
          w => w.sourceComponentId !== id && w.targetComponentId !== id
        ),
      }));
    },
    [updateDiagram]
  );

  // 添加导线
  const addWire = useCallback(
    ({ sourceComponentId, sourcePortId, targetComponentId, targetPortId, points }: {
      sourceComponentId: string;
      sourcePortId: string;
      targetComponentId: string;
      targetPortId: string;
      points: Array<{ x: number; y: number }>;
    }) => {
      // 防止重复连线
      const exists = diagram.wires.some(
        w =>
          (w.sourceComponentId === sourceComponentId &&
            w.sourcePortId === sourcePortId &&
            w.targetComponentId === targetComponentId &&
            w.targetPortId === targetPortId) ||
          (w.sourceComponentId === targetComponentId &&
            w.sourcePortId === targetPortId &&
            w.targetComponentId === sourceComponentId &&
            w.targetPortId === sourcePortId)
      );
      if (exists) return;

      const newWire: CircuitWire = { id: uuidv4(), sourceComponentId, sourcePortId, targetComponentId, targetPortId, points };
      updateDiagram(d => ({
        ...d,
        wires: [...d.wires, newWire],
        components: d.components.map(c => ({
          ...c,
          ports: c.ports.map(p => {
            if ((c.id === sourceComponentId && p.id === sourcePortId) ||
                (c.id === targetComponentId && p.id === targetPortId)) {
              return { ...p, connected: true };
            }
            return p;
          }),
        })),
      }));
    },
    [diagram.wires, updateDiagram]
  );

  // 删除导线
  const deleteWire = useCallback(
    (id: string) => {
      const wire = diagram.wires.find(w => w.id === id);
      updateDiagram(d => ({
        ...d,
        wires: d.wires.filter(w => w.id !== id),
        components: wire
          ? d.components.map(c => ({
              ...c,
              ports: c.ports.map(p => {
                if ((c.id === wire.sourceComponentId && p.id === wire.sourcePortId) ||
                    (c.id === wire.targetComponentId && p.id === wire.targetPortId)) {
                  return { ...p, connected: false };
                }
                return p;
              }),
            }))
          : d.components,
      }));
    },
    [diagram.wires, updateDiagram]
  );

  // 撤销
  const undo = useCallback(() => {
    if (historyIdx.current > 0) {
      historyIdx.current--;
      setDiagram(historyRef.current[historyIdx.current]);
    }
  }, []);

  // 重做
  const redo = useCallback(() => {
    if (historyIdx.current < historyRef.current.length - 1) {
      historyIdx.current++;
      setDiagram(historyRef.current[historyIdx.current]);
    }
  }, []);

  // 清空画布
  const clearDiagram = useCallback(() => {
    const empty = createEmptyDiagram();
    updateDiagram(() => empty);
    setSelectedId(null);
    setSimulationResult(null);
    setAnalysisResult(null);
    aiRefMapRef.current.clear();
  }, [updateDiagram]);

  // 运行仿真（DC + AC + 瞬态）
  const runSimulation = useCallback(async () => {
    setIsSimulating(true);
    setSimulationResult(null);

    // 模拟异步计算
    await new Promise(resolve => setTimeout(resolve, 300));

    try {
      // 1. DC 分析
      const result = simulateDC(diagram);

      // 2. AC 小信号分析（如果有电容或电感）
      const hasReactive = diagram.components.some(
        c => c.type === 'capacitor' || c.type === 'inductor'
      );
      if (hasReactive && result.success) {
        try {
          const acResult = simulateAC(diagram, 1, 1e6, 50);
          result.acData = acResult.success ? (acResult.acData ?? undefined) : undefined;
        } catch (e) {
          console.warn('[AC Analysis] Failed:', e);
        }
      }

      // 3. 瞬态分析（如果有电容或电感，且电压源有频率）
      const hasACSource = diagram.components.some(
        c => (c.type === 'voltage_source' || c.type === 'current_source') &&
             c.properties.frequency && c.properties.frequency > 0
      );
      if (hasReactive && hasACSource && result.success) {
        try {
          // 找到最大频率来确定仿真时长（至少3个周期）
          const freq = Math.max(...diagram.components
            .filter(c => c.properties.frequency && c.properties.frequency > 0)
            .map(c => c.properties.frequency!));
          const duration = Math.min(3 / freq, 0.1); // 最长100ms
          const transientResult = simulateTransient(diagram, duration, duration / 200);
          result.transientData = transientResult.success ? (transientResult.transientData ?? undefined) : undefined;
        } catch (e) {
          console.warn('[Transient Analysis] Failed:', e);
        }
      }

      setSimulationResult(result);
    } finally {
      setIsSimulating(false);
    }
  }, [diagram]);

  // 运行电路分析
  const runAnalysis = useCallback(() => {
    const result = analyzeCircuit(diagram);
    setAnalysisResult(result);
  }, [diagram]);

  // 导出 JSON
  const exportJSON = useCallback(() => {
    const json = JSON.stringify(diagram, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${diagram.name}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [diagram]);

  // 导出仿真结果 CSV
  const exportSimulationCSV = useCallback(() => {
    if (!simulationResult) return;

    const rows: string[] = ['节点ID,电压(V)', ...simulationResult.nodes.map(n => `${n.id},${n.voltage}`)];
    rows.push('', '支路ID,电流(A),功率(W)');
    simulationResult.branches.forEach(b => rows.push(`${b.id},${b.current},${b.power}`));

    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `simulation_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [simulationResult]);

  /**
   * 将当前 SVG 画布克隆为一个独立的、可序列化的 SVGSVGElement。
   * 设置正确的 xmlns、width、height、viewBox 和白色背景。
   */
  const buildExportSVG = useCallback((): { svgStr: string; width: number; height: number } | null => {
    const svgEl = svgRef.current;
    if (!svgEl) {
      alert('未找到画布，请先绘制电路');
      return null;
    }

    const bbox = svgEl.getBoundingClientRect();
    const w = Math.round(bbox.width) || 1200;
    const h = Math.round(bbox.height) || 800;

    // 深克隆，保留所有子元素
    const clone = svgEl.cloneNode(true) as SVGSVGElement;

    // 必须设置 xmlns，否则序列化的 SVG 无法被 <img> 正确解析
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    clone.setAttribute('width', String(w));
    clone.setAttribute('height', String(h));
    // viewBox 与屏幕尺寸一致（画布本身是 100% 宽高，viewBox 就是它的像素尺寸）
    if (!clone.getAttribute('viewBox')) {
      clone.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }

    // 插入白色背景
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('x', '0');
    bg.setAttribute('y', '0');
    bg.setAttribute('width', String(w));
    bg.setAttribute('height', String(h));
    bg.setAttribute('fill', '#f8f9fa');
    clone.insertBefore(bg, clone.firstChild);

    const svgStr = new XMLSerializer().serializeToString(clone);
    return { svgStr, width: w, height: h };
  }, [svgRef]);

  // 导出 SVG
  const exportSVG = useCallback(() => {
    const result = buildExportSVG();
    if (!result) return;

    const blob = new Blob([result.svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${diagram.name || 'circuit'}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [diagram.name, buildExportSVG]);

  // 导出 PNG（使用 data: URI 避免跨域 tainted canvas 问题）
  const exportPNG = useCallback(() => {
    const result = buildExportSVG();
    if (!result) return;

    const { svgStr, width, height } = result;
    const SCALE = 2; // 2x 高清

    // 使用 data: URI 而非 blob: URI，避免 Chrome/Firefox 的 tainted canvas 限制
    const encoded = btoa(unescape(encodeURIComponent(svgStr)));
    const dataUrl = `data:image/svg+xml;base64,${encoded}`;

    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width * SCALE;
      canvas.height = height * SCALE;
      const ctx = canvas.getContext('2d')!;
      ctx.scale(SCALE, SCALE);
      ctx.fillStyle = '#f8f9fa';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      // 用 toDataURL 代替 toBlob，更安全（部分浏览器 toBlob 对 canvas 有安全限制）
      try {
        const pngDataUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngDataUrl;
        a.download = `${diagram.name || 'circuit'}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch {
        // 如果 toDataURL 也失败（极少数情况），降级提示用户导出 SVG
        alert('PNG 导出受浏览器安全限制，请改用"导出 SVG"功能');
      }
    };
    img.onerror = (e) => {
      console.error('PNG export img load error:', e);
      alert('PNG 导出失败（SVG 图像加载错误），请尝试"导出 SVG"');
    };
    img.src = dataUrl;
  }, [diagram.name, buildExportSVG]);

  // 导入 JSON
  const importJSON = useCallback((jsonStr: string) => {
    try {
      const parsed = JSON.parse(jsonStr) as CircuitDiagram;
      parsed.createdAt = new Date(parsed.createdAt);
      parsed.updatedAt = new Date(parsed.updatedAt);
      updateDiagram(() => parsed);
      setSelectedId(null);
      aiRefMapRef.current.clear();
    } catch {
      alert('导入失败：无效的 JSON 格式');
    }
  }, [updateDiagram]);

  // 加载模板
  const loadTemplate = useCallback((template: CircuitTemplate) => {
    const newDiagram = template.buildDiagram();
    updateDiagram(() => newDiagram);
    setSelectedId(null);
    setSimulationResult(null);
    setAnalysisResult(null);
    aiRefMapRef.current.clear();
  }, [updateDiagram]);

  // 应用 AI 操作（支持 add_component / add_wire / clear_all）
  const applyAIActions = useCallback(
    (actions: Array<{
      type: string;
      label?: string;
      payload?: Record<string, unknown>;
    }>) => {
    // ref → componentId 映射，持久化以支持逐个应用操作
    const refMap = aiRefMapRef.current;

      // 第一遍：处理所有 add_component，建立 ref 映射
      actions.forEach(action => {
        if (action.type === 'add_component' && action.payload) {
          const { ref, componentType, x = 100, y = 100, properties = {} } = action.payload as Record<string, unknown>;
          const ct = componentType as ComponentType;
          if (!ct) return;

          const def = COMPONENT_DEFS[ct];
          if (!def) return;

          const compId = uuidv4();
          const newComp: CircuitComponent = {
            id: compId,
            type: ct,
            label: `${def.defaultProperties.label || ct}`,
            x: x as number,
            y: y as number,
            rotation: 0,
            properties: { ...def.defaultProperties, ...(properties as Record<string, number>) },
            ports: def.ports.map(p => ({
              id: p.id,
              componentId: compId,
              name: p.name,
              x: p.x,
              y: p.y,
              connected: false,
            })),
          };

          // 建立 ref 映射（用于后续 add_wire）
          if (ref && typeof ref === 'string') {
            refMap.set(ref, compId);
          }

          updateDiagram(d => ({
            ...d,
            components: [...d.components, newComp],
          }));
        }
      });

      // 第二遍：处理 clear_all
      actions.forEach(action => {
        if (action.type === 'clear_all') {
          clearDiagram();
        }
      });

      // 第三遍：处理 add_wire（在组件都添加完成后）
      actions.forEach(action => {
        if (action.type === 'add_wire' && action.payload) {
          const { fromRef, fromPort, toRef, toPort } = action.payload as Record<string, unknown>;
          if (!fromRef || !fromPort || !toRef || !toPort) return;

          const srcId = refMap.get(fromRef as string);
          const tgtId = refMap.get(toRef as string);
          if (!srcId || !tgtId) {
            console.warn(`[AI Wire] 找不到 ref: ${fromRef}→${srcId || '?'}, ${toRef}→${tgtId || '?'}`);
            return;
          }

          // 直接在 diagram 上操作，避免 addWire 的闭包捕获旧 state
          updateDiagram(d => {
            const exists = d.wires.some(
              w =>
                (w.sourceComponentId === srcId &&
                  w.sourcePortId === (fromPort as string) &&
                  w.targetComponentId === tgtId &&
                  w.targetPortId === (toPort as string)) ||
                (w.sourceComponentId === tgtId &&
                  w.sourcePortId === (toPort as string) &&
                  w.targetComponentId === srcId &&
                  w.targetPortId === (fromPort as string))
            );
            if (exists) return d;

            const newWire: CircuitWire = {
              id: uuidv4(),
              sourceComponentId: srcId,
              sourcePortId: fromPort as string,
              targetComponentId: tgtId,
              targetPortId: toPort as string,
              points: [],
            };

            // 同步更新端口 connected 状态
            return {
              ...d,
              wires: [...d.wires, newWire],
              components: d.components.map(c => ({
                ...c,
                ports: c.ports.map(p => {
                  if ((c.id === srcId && p.id === (fromPort as string)) ||
                      (c.id === tgtId && p.id === (toPort as string))) {
                    return { ...p, connected: true };
                  }
                  return p;
                }),
              })),
            };
          });
        }
      });
    },
    [updateDiagram, clearDiagram]
  );

  // 选中的组件和导线
  const selectedComponent = diagram.components.find(c => c.id === selectedId) || null;
  const selectedWire = diagram.wires.find(w => w.id === selectedId) || null;
  const errorComponentIds = analysisResult?.errors
    .filter(e => e.componentId)
    .map(e => e.componentId!) || [];

  return {
    diagram,
    selectedId,
    selectedComponent,
    selectedWire,
    simulationResult,
    analysisResult,
    isSimulating,
    errorComponentIds,
    svgRef,
    setSelectedId,
    addComponent,
    moveComponent,
    updateComponent,
    deleteComponent,
    addWire,
    deleteWire,
    undo,
    redo,
    clearDiagram,
    runSimulation,
    runAnalysis,
    exportJSON,
    exportSimulationCSV,
    exportSVG,
    exportPNG,
    importJSON,
    loadTemplate,
    applyAIActions,
  };
}
