/**
 * 电路设计工作台主页面
 * 集成：拖拽画图 + 电路仿真 + AI 辅助
 */

import React, { useState, useCallback, useRef } from 'react';
import { ComponentType } from '../types';
import { useCircuit } from '../hooks/useCircuit';
import { ComponentPalette } from '../components/canvas/ComponentPalette';
import { CircuitCanvas } from '../components/canvas/CircuitCanvas';
import { PropertyPanel } from '../components/canvas/PropertyPanel';
import { SimulationPanel } from '../components/canvas/SimulationPanel';
import { AIAssistant } from '../components/canvas/AIAssistant';
import { CIRCUIT_TEMPLATES, CircuitTemplate } from '../circuit/templates';

type WorkspaceLayout = 'standard' | 'ai-focus' | 'sim-focus';

export const CircuitStudio: React.FC = () => {
  const {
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
  } = useCircuit();

  const [layout, setLayout] = useState<WorkspaceLayout>('standard');
  const [showAI, setShowAI] = useState(true);
  const [showSimPanel, setShowSimPanel] = useState(true);
  const [showTemplates, setShowTemplates] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 从组件库点击添加（放置在画布中心）
  const handlePaletteAdd = useCallback(
    (type: ComponentType) => {
      addComponent(type, 200 + Math.random() * 100, 150 + Math.random() * 100);
    },
    [addComponent]
  );

  // 自动连线：连接画布上未连接的相邻元件
  const handleAutoConnect = useCallback(() => {
    const comps = diagram.components;
    for (let i = 0; i < comps.length; i++) {
      for (let j = i + 1; j < comps.length; j++) {
        const a = comps[i];
        const b = comps[j];
        // 找未连接的端口
        const unconnA = a.ports.find(p => !p.connected);
        const unconnB = b.ports.find(p => !p.connected);
        if (unconnA && unconnB) {
          const dx = (b.x + unconnB.x) - (a.x + unconnA.x);
          const dy = (b.y + unconnB.y) - (a.y + unconnA.y);
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 200) {
            addWire({
              sourceComponentId: a.id,
              sourcePortId: unconnA.id,
              targetComponentId: b.id,
              targetPortId: unconnB.id,
              points: [],
            });
          }
        }
      }
    }
  }, [diagram, addWire]);

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const text = ev.target?.result as string;
      importJSON(text);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="flex flex-col h-full" style={{ background: '#f5f5f5', overflow: 'hidden' }}>
      {/* 顶部工具栏 */}
      <div
        className="flex items-center gap-2 px-4"
        style={{
          height: 48,
          background: '#fff',
          borderBottom: '1px solid #e8e8e8',
          boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
          flexShrink: 0,
          zIndex: 10,
        }}
      >
        {/* 应用 Logo */}
        <div className="flex items-center gap-2" style={{ marginRight: 12 }}>
          <span style={{ fontSize: 20 }}>⚡</span>
          <span style={{ fontWeight: 700, fontSize: 15, color: '#1a1a2e' }}>Circuit AI Studio</span>
        </div>

        {/* 分隔线 */}
        <div style={{ width: 1, height: 24, background: '#eee' }} />

        {/* 文件操作 */}
        <ToolbarGroup>
          <ToolbarBtn icon="↩" title="撤销 (Ctrl+Z)" onClick={undo} />
          <ToolbarBtn icon="↪" title="重做 (Ctrl+Y)" onClick={redo} />
        </ToolbarGroup>

        <div style={{ width: 1, height: 24, background: '#eee' }} />

        <ToolbarGroup>
          <ToolbarBtn icon="🗑️" title="清空画布" onClick={() => {
            if (window.confirm('确定清空画布？')) clearDiagram();
          }} />
          <ToolbarBtn icon="📂" title="模板库" onClick={() => setShowTemplates(true)} />
          <ToolbarBtn icon="📤" title="导出 JSON" onClick={exportJSON} />
          <ToolbarBtn icon="📥" title="导入 JSON" onClick={() => fileInputRef.current?.click()} />
          <input ref={fileInputRef} type="file" accept=".json" style={{ display: 'none' }} onChange={handleImport} />
          <ToolbarBtn icon="🖼️" title="导出 SVG 矢量图" onClick={exportSVG} />
          <ToolbarBtn icon="📸" title="导出 PNG 图片（2x）" onClick={exportPNG} />
        </ToolbarGroup>

        <div style={{ width: 1, height: 24, background: '#eee' }} />

        {/* 仿真 */}
        <button
          onClick={runSimulation}
          disabled={isSimulating}
          style={{
            padding: '5px 16px',
            background: isSimulating ? '#95de64' : '#52c41a',
            border: 'none',
            borderRadius: 6,
            color: '#fff',
            fontSize: 13,
            fontWeight: 700,
            cursor: isSimulating ? 'not-allowed' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {isSimulating ? '⏳' : '▶'} {isSimulating ? '仿真中...' : '运行仿真'}
        </button>

        <div className="flex-1" />

        {/* 布局切换 */}
        <ToolbarGroup>
          <ToolbarBtn
            icon="▣"
            title="标准布局"
            active={layout === 'standard'}
            onClick={() => setLayout('standard')}
          />
          <ToolbarBtn
            icon="🤖"
            title="AI 优先布局"
            active={layout === 'ai-focus'}
            onClick={() => setLayout('ai-focus')}
          />
        </ToolbarGroup>

        <ToolbarBtn
          icon={showAI ? '🤖' : '💬'}
          title={showAI ? '隐藏 AI 面板' : '显示 AI 面板'}
          active={showAI}
          onClick={() => setShowAI(v => !v)}
        />

        <ToolbarBtn
          icon="📈"
          title={showSimPanel ? '隐藏仿真面板' : '显示仿真面板'}
          active={showSimPanel}
          onClick={() => setShowSimPanel(v => !v)}
        />

        {/* 统计信息 */}
        <div style={{ fontSize: 11, color: '#888', marginLeft: 8 }}>
          {diagram.components.length} 元件 · {diagram.wires.length} 导线
        </div>
      </div>

      {/* 主工作区 */}
      <div className="flex flex-1 overflow-hidden">
        {/* 左侧：元件面板 */}
        <ComponentPalette onAddComponent={handlePaletteAdd} />

        {/* 中间：画布 + 仿真面板 */}
        <div className="flex flex-col flex-1 overflow-hidden">
          {/* 画布区域 */}
          <div className="flex flex-1 overflow-hidden">
            {/* 主画布 */}
            <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
              <CircuitCanvas
                ref={svgRef}
                components={diagram.components}
                wires={diagram.wires}
                selectedId={selectedId}
                errorComponentIds={errorComponentIds}
                onSelectComponent={setSelectedId}
                onMoveComponent={moveComponent}
                onAddComponent={addComponent}
                onAddWire={addWire}
                onDeleteComponent={deleteComponent}
                onDeleteWire={deleteWire}
              />

              {/* 帮助提示（空画布时显示） */}
              {diagram.components.length === 0 && (
                <div
                  style={{
                    position: 'absolute',
                    top: '50%',
                    left: '50%',
                    transform: 'translate(-50%,-50%)',
                    textAlign: 'center',
                    pointerEvents: 'none',
                    color: '#bbb',
                  }}
                >
                  <div style={{ fontSize: 48, marginBottom: 12 }}>⚡</div>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>开始设计你的电路</div>
                  <div style={{ fontSize: 13, marginTop: 8 }}>
                    从左侧拖拽元件到画布，或让 AI 助手帮你生成
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4, color: '#ccc' }}>
                    滚轮缩放 · Alt+拖拽平移 · 点击端口连线
                  </div>
                </div>
              )}
            </div>

            {/* 右侧：属性面板 */}
            <PropertyPanel
              selectedComponent={selectedComponent}
              selectedWire={selectedWire}
              onUpdateComponent={updateComponent}
              onDeleteComponent={id => {
                deleteComponent(id);
                setSelectedId(null);
              }}
              onDeleteWire={id => {
                deleteWire(id);
                setSelectedId(null);
              }}
            />
          </div>

          {/* 底部：仿真控制台 */}
          {showSimPanel && (
            <SimulationPanel
              result={simulationResult}
              isRunning={isSimulating}
              onRunSimulation={runSimulation}
              onExportResults={exportSimulationCSV}
            />
          )}
        </div>

        {/* 右侧：AI 助手 */}
        {showAI && (
          <div style={{ width: 300, flexShrink: 0, overflow: 'hidden' }}>
            <AIAssistant
              diagram={diagram}
              simulationResult={simulationResult}
              analysisResult={analysisResult}
              onApplyActions={applyAIActions}
              onRunAnalysis={runAnalysis}
              onAutoConnect={handleAutoConnect}
              onClearDiagram={clearDiagram}
            />
          </div>
        )}
      </div>

      {/* 模板选择弹窗 */}
      {showTemplates && (
        <TemplateModal
          onSelect={tpl => {
            if (diagram.components.length > 0) {
              if (!window.confirm('加载模板将替换当前画布，确定继续？')) return;
            }
            loadTemplate(tpl);
            setShowTemplates(false);
          }}
          onClose={() => setShowTemplates(false)}
        />
      )}
    </div>
  );
};

// ============================================================
// 工具栏辅助组件
// ============================================================
const ToolbarGroup: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex items-center gap-1">{children}</div>
);

const ToolbarBtn: React.FC<{
  icon: string;
  title: string;
  onClick?: () => void;
  active?: boolean;
}> = ({ icon, title, onClick, active = false }) => (
  <button
    onClick={onClick}
    title={title}
    style={{
      padding: '4px 8px',
      background: active ? '#e6f4ff' : 'transparent',
      border: active ? '1px solid #91caff' : '1px solid transparent',
      borderRadius: 4,
      fontSize: 14,
      cursor: 'pointer',
      color: active ? '#0958d9' : '#555',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: 32,
      height: 32,
      transition: 'all 0.15s',
    }}
    onMouseEnter={e => {
      if (!active) (e.currentTarget as HTMLElement).style.background = '#f5f5f5';
    }}
    onMouseLeave={e => {
      if (!active) (e.currentTarget as HTMLElement).style.background = 'transparent';
    }}
  >
    {icon}
  </button>
);

// ============================================================
// 模板选择弹窗
// ============================================================
const DIFFICULTY_LABEL: Record<string, string> = {
  beginner: '入门',
  intermediate: '进阶',
  advanced: '高阶',
};
const CATEGORY_LABEL: Record<string, string> = {
  basic: '基础',
  analog: '模拟',
  digital: '数字',
  power: '电源',
};
const DIFFICULTY_COLOR: Record<string, string> = {
  beginner: '#52c41a',
  intermediate: '#fa8c16',
  advanced: '#f5222d',
};

const TemplateModal: React.FC<{
  onSelect: (tpl: CircuitTemplate) => void;
  onClose: () => void;
}> = ({ onSelect, onClose }) => {
  const [filter, setFilter] = useState<string>('all');
  const categories = ['all', 'basic', 'analog', 'digital', 'power'];

  const filtered = filter === 'all'
    ? CIRCUIT_TEMPLATES
    : CIRCUIT_TEMPLATES.filter(t => t.category === filter);

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'rgba(0,0,0,0.55)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          background: '#fff', borderRadius: 12,
          width: 720, maxHeight: '80vh',
          display: 'flex', flexDirection: 'column',
          boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
          overflow: 'hidden',
        }}
      >
        {/* 弹窗头 */}
        <div style={{
          padding: '16px 20px', borderBottom: '1px solid #f0f0f0',
          display: 'flex', alignItems: 'center', gap: 10,
        }}>
          <span style={{ fontSize: 20 }}>📂</span>
          <span style={{ fontWeight: 700, fontSize: 16 }}>教学电路模板库</span>
          <span style={{ color: '#888', fontSize: 13, marginLeft: 4 }}>
            选择模板快速开始，共 {CIRCUIT_TEMPLATES.length} 个预设电路
          </span>
          <div style={{ flex: 1 }} />
          <button
            onClick={onClose}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              fontSize: 18, color: '#888', lineHeight: 1,
            }}
          >×</button>
        </div>

        {/* 分类筛选 */}
        <div style={{
          padding: '10px 20px', borderBottom: '1px solid #f5f5f5',
          display: 'flex', gap: 8,
        }}>
          {categories.map(cat => (
            <button
              key={cat}
              onClick={() => setFilter(cat)}
              style={{
                padding: '3px 12px',
                background: filter === cat ? '#1677ff' : '#f5f5f5',
                border: 'none',
                borderRadius: 20,
                color: filter === cat ? '#fff' : '#555',
                fontSize: 12,
                cursor: 'pointer',
                fontWeight: filter === cat ? 600 : 400,
              }}
            >
              {cat === 'all' ? '全部' : CATEGORY_LABEL[cat]}
            </button>
          ))}
        </div>

        {/* 模板网格 */}
        <div style={{
          padding: 20,
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 12,
          overflowY: 'auto',
          flex: 1,
        }}>
          {filtered.map(tpl => (
            <div
              key={tpl.id}
              onClick={() => onSelect(tpl)}
              style={{
                border: '1px solid #e8e8e8',
                borderRadius: 10,
                padding: '14px 16px',
                cursor: 'pointer',
                transition: 'all 0.15s',
                background: '#fafafa',
              }}
              onMouseEnter={e => {
                (e.currentTarget as HTMLElement).style.borderColor = '#1677ff';
                (e.currentTarget as HTMLElement).style.background = '#f0f5ff';
                (e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)';
                (e.currentTarget as HTMLElement).style.boxShadow = '0 4px 12px rgba(22,119,255,0.15)';
              }}
              onMouseLeave={e => {
                (e.currentTarget as HTMLElement).style.borderColor = '#e8e8e8';
                (e.currentTarget as HTMLElement).style.background = '#fafafa';
                (e.currentTarget as HTMLElement).style.transform = 'none';
                (e.currentTarget as HTMLElement).style.boxShadow = 'none';
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 22 }}>{tpl.thumbnail}</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{tpl.name}</div>
                  <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>
                    <span style={{
                      background: '#f0f5ff', color: '#1677ff',
                      fontSize: 10, padding: '1px 6px', borderRadius: 10,
                    }}>
                      {CATEGORY_LABEL[tpl.category]}
                    </span>
                    <span style={{
                      background: `${DIFFICULTY_COLOR[tpl.difficulty]}18`,
                      color: DIFFICULTY_COLOR[tpl.difficulty],
                      fontSize: 10, padding: '1px 6px', borderRadius: 10,
                    }}>
                      {DIFFICULTY_LABEL[tpl.difficulty]}
                    </span>
                  </div>
                </div>
              </div>
              <p style={{ fontSize: 11, color: '#666', margin: 0, lineHeight: 1.5 }}>
                {tpl.description}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 8 }}>
                {tpl.tags.map(tag => (
                  <span key={tag} style={{
                    background: '#f5f5f5', color: '#888',
                    fontSize: 10, padding: '1px 6px', borderRadius: 8,
                  }}>{tag}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
