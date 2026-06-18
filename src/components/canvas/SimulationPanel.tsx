/**
 * 仿真结果面板
 * 显示节点电压、支路电流、波形图等仿真结果
 */

import React, { useState, useMemo } from 'react';
import { SimulationResult, WaveformData } from '../../types';

interface SimulationPanelProps {
  result: SimulationResult | null;
  isRunning: boolean;
  onRunSimulation: () => void;
  onExportResults: () => void;
}

export const SimulationPanel: React.FC<SimulationPanelProps> = ({
  result,
  isRunning,
  onRunSimulation,
  onExportResults,
}) => {
  const [activeTab, setActiveTab] = useState<'nodes' | 'branches' | 'waveform' | 'ac' | 'transient'>('waveform');

  return (
    <div
      className="flex flex-col"
      style={{
        height: 260,
        background: '#1a1a2e',
        borderTop: '2px solid #16213e',
        color: '#e0e0e0',
      }}
    >
      {/* 工具栏 */}
      <div
        className="flex items-center gap-2 px-3"
        style={{ height: 38, borderBottom: '1px solid #16213e', flexShrink: 0 }}
      >
        <span style={{ fontSize: 12, fontWeight: 600, color: '#a0e0a0' }}>⚡ 仿真控制台</span>
        <div className="flex-1" />

        {/* 标签页 */}
        {(['waveform', 'nodes', 'branches', 'ac', 'transient'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            style={{
              padding: '2px 10px',
              background: activeTab === tab ? '#0f3460' : 'transparent',
              border: activeTab === tab ? '1px solid #e94560' : '1px solid transparent',
              borderRadius: 3,
              color: activeTab === tab ? '#e94560' : '#888',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            {tab === 'waveform' ? '📈 波形' : tab === 'nodes' ? '🔵 节点' : tab === 'branches' ? '🔴 支路' : tab === 'ac' ? '📡 频响' : '⏱ 瞬态'}
          </button>
        ))}

        <div style={{ width: 1, background: '#333', height: 20, margin: '0 4px' }} />

        <button
          onClick={onRunSimulation}
          disabled={isRunning}
          style={{
            padding: '3px 12px',
            background: isRunning ? '#555' : '#27ae60',
            border: 'none',
            borderRadius: 4,
            color: 'white',
            fontSize: 11,
            cursor: isRunning ? 'not-allowed' : 'pointer',
            fontWeight: 600,
          }}
        >
          {isRunning ? '⏳ 仿真中...' : '▶ 运行仿真'}
        </button>

        {result?.success && (
          <button
            onClick={onExportResults}
            style={{
              padding: '3px 10px',
              background: 'transparent',
              border: '1px solid #555',
              borderRadius: 4,
              color: '#aaa',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            ↓ 导出
          </button>
        )}
      </div>

      {/* 内容区 */}
      <div className="flex-1 overflow-auto p-2">
        {!result && !isRunning && (
          <div className="flex items-center justify-center h-full" style={{ color: '#555' }}>
            <div className="text-center">
              <div style={{ fontSize: 24 }}>🔬</div>
              <p style={{ fontSize: 12, marginTop: 4 }}>点击"运行仿真"开始电路分析</p>
            </div>
          </div>
        )}

        {isRunning && (
          <div className="flex items-center justify-center h-full">
            <div className="text-center" style={{ color: '#27ae60' }}>
              <div style={{ fontSize: 24 }}>⚡</div>
              <p style={{ fontSize: 12, marginTop: 4 }}>仿真计算中...</p>
            </div>
          </div>
        )}

        {result && !isRunning && (
          <>
            {!result.success && (
              <div
                style={{
                  background: '#2d1010',
                  border: '1px solid #e74c3c',
                  borderRadius: 4,
                  padding: '8px 12px',
                  color: '#e74c3c',
                  fontSize: 12,
                }}
              >
                ❌ 仿真失败: {result.errorMessage}
              </div>
            )}

            {result.success && (
              <>
                {/* 摘要 */}
                <div className="flex gap-4 mb-2" style={{ fontSize: 11 }}>
                  <span style={{ color: '#27ae60' }}>
                    ✓ 仿真成功 ({result.simulationTime}ms)
                  </span>
                  <span style={{ color: '#888' }}>总功率: {formatNum(result.totalPower)}W</span>
                  <span style={{ color: '#888' }}>节点数: {result.nodes.length}</span>
                  <span style={{ color: '#888' }}>支路数: {result.branches.length}</span>
                </div>

                {activeTab === 'waveform' && (
                  <WaveformChart waveforms={result.waveforms} />
                )}

                {activeTab === 'nodes' && (
                  <NodeTable nodes={result.nodes} />
                )}

                {activeTab === 'branches' && (
                  <BranchTable branches={result.branches} />
                )}

                {activeTab === 'ac' && result.acData && (
                  <SafeRender fallbackTitle="AC 频率响应图渲染失败">
                    <BodePlot acData={result.acData} />
                  </SafeRender>
                )}

                {activeTab === 'ac' && !result.acData && (
                  <div style={{ color: '#555', fontSize: 12, textAlign: 'center', paddingTop: 20 }}>
                    无 AC 分析数据（电路中需要包含电容或电感）
                  </div>
                )}

                {activeTab === 'transient' && result.transientData && (
                  <SafeRender fallbackTitle="瞬态分析图渲染失败">
                    <TransientChart transientData={result.transientData} />
                  </SafeRender>
                )}

                {activeTab === 'transient' && !result.transientData && (
                  <div style={{ color: '#555', fontSize: 12, textAlign: 'center', paddingTop: 20 }}>
                    无瞬态分析数据（电路中需要包含 AC 源）
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};

// ============================================================
// 波形图组件
// ============================================================
const WaveformChart: React.FC<{ waveforms: WaveformData[] }> = ({ waveforms }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const width = 580;
  const height = 130;
  const padL = 48;
  const padR = 12;
  const padT = 10;
  const padB = 24;

  const chartW = width - padL - padR;
  const chartH = height - padT - padB;

  if (waveforms.length === 0) {
    return (
      <div style={{ color: '#555', fontSize: 12, textAlign: 'center', paddingTop: 20 }}>
        无波形数据（电路中没有 AC 源）
      </div>
    );
  }

  // 计算全局时间和幅值范围
  const allPoints = waveforms.flatMap(w => w.points);
  const minT = Math.min(...allPoints.map(p => p.time));
  const maxT = Math.max(...allPoints.map(p => p.time));
  const minV = Math.min(...allPoints.map(p => p.value));
  const maxV = Math.max(...allPoints.map(p => p.value));
  const rangeT = maxT - minT || 1;
  const rangeV = maxV - minV || 1;

  const toX = (t: number) => padL + ((t - minT) / rangeT) * chartW;
  const toY = (v: number) => padT + (1 - (v - minV) / rangeV) * chartH;

  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
      {/* 背景 */}
      <rect x={padL} y={padT} width={chartW} height={chartH} fill="#0a0a1a" rx={2} />

      {/* 网格线 */}
      {[0, 0.25, 0.5, 0.75, 1].map(r => {
        const y = padT + r * chartH;
        const v = maxV - r * rangeV;
        return (
          <g key={r}>
            <line x1={padL} y1={y} x2={padL + chartW} y2={y} stroke="#1a1a3a" strokeWidth={1} />
            <text x={padL - 3} y={y + 3} textAnchor="end" fontSize={8} fill="#555">
              {formatNum(v)}
            </text>
          </g>
        );
      })}

      {/* 时间轴 */}
      {[0, 0.25, 0.5, 0.75, 1].map(r => {
        const x = padL + r * chartW;
        const t = minT + r * rangeT;
        return (
          <g key={r}>
            <line x1={x} y1={padT} x2={x} y2={padT + chartH} stroke="#1a1a3a" strokeWidth={1} />
            <text x={x} y={padT + chartH + 12} textAnchor="middle" fontSize={8} fill="#555">
              {t.toFixed(1)}ms
            </text>
          </g>
        );
      })}

      {/* 波形线 */}
      {waveforms.map((waveform, idx) => {
        const points = waveform.points
          .map(p => `${toX(p.time)},${toY(p.value)}`)
          .join(' ');
        const isHovered = hoveredIdx === idx;
        return (
          <polyline
            key={idx}
            points={points}
            fill="none"
            stroke={waveform.color}
            strokeWidth={isHovered ? 2.5 : 1.5}
            opacity={hoveredIdx === null || isHovered ? 1 : 0.3}
            style={{ cursor: 'pointer', transition: 'opacity 0.15s' }}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
          />
        );
      })}

      {/* 图例 */}
      {waveforms.map((w, idx) => (
        <g
          key={idx}
          transform={`translate(${padL + idx * 150}, ${height - 2})`}
          style={{ cursor: 'pointer' }}
          onMouseEnter={() => setHoveredIdx(idx)}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <line x1={0} y1={-4} x2={14} y2={-4} stroke={w.color} strokeWidth={2} />
          <text x={16} y={-1} fontSize={9} fill={w.color}>
            {w.label} ({w.unit})
          </text>
        </g>
      ))}
    </svg>
  );
};

// ============================================================
// 节点电压表
// ============================================================
const NodeTable: React.FC<{ nodes: Array<{ id: string; voltage: number }> }> = ({ nodes }) => (
  <div style={{ overflowX: 'auto' }}>
    <table style={{ width: '100%', fontSize: 11, borderCollapse: 'collapse' }}>
      <thead>
        <tr style={{ background: '#0f3460', color: '#e94560' }}>
          <th style={thStyle}>节点 ID</th>
          <th style={thStyle}>电压 (V)</th>
          <th style={thStyle}>相对地电位</th>
        </tr>
      </thead>
      <tbody>
        {nodes.map((node, i) => (
          <tr key={node.id} style={{ background: i % 2 === 0 ? '#111' : '#161616' }}>
            <td style={tdStyle}>{node.id.substring(0, 16)}</td>
            <td style={{ ...tdStyle, color: '#27ae60', fontFamily: 'monospace' }}>
              {formatNum(node.voltage)} V
            </td>
            <td style={tdStyle}>
              <div
                style={{
                  background: '#27ae60',
                  height: 6,
                  borderRadius: 3,
                  width: `${Math.min(100, Math.abs(node.voltage) * 10)}%`,
                  minWidth: 2,
                }}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

// ============================================================
// 支路电流表
// ============================================================
const BranchTable: React.FC<{
  branches: Array<{ id: string; current: number; power: number }>;
}> = ({ branches }) => (
  <div style={{ overflowX: 'auto' }}>
    <table style={{ width: '100%', fontSize: 11, borderCollapse: 'collapse' }}>
      <thead>
        <tr style={{ background: '#0f3460', color: '#e94560' }}>
          <th style={thStyle}>支路 ID</th>
          <th style={thStyle}>电流 (A)</th>
          <th style={thStyle}>功率 (W)</th>
        </tr>
      </thead>
      <tbody>
        {branches.map((branch, i) => (
          <tr key={branch.id} style={{ background: i % 2 === 0 ? '#111' : '#161616' }}>
            <td style={tdStyle}>{branch.id.substring(0, 16)}</td>
            <td style={{ ...tdStyle, color: '#3498db', fontFamily: 'monospace' }}>
              {formatNum(branch.current)} A
            </td>
            <td style={{ ...tdStyle, color: '#f39c12', fontFamily: 'monospace' }}>
              {formatNum(branch.power)} W
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const thStyle: React.CSSProperties = {
  padding: '4px 8px',
  textAlign: 'left',
  fontWeight: 600,
};

const tdStyle: React.CSSProperties = {
  padding: '3px 8px',
  color: '#ccc',
};

function formatNum(v: number): string {
  if (Math.abs(v) >= 1000) return v.toFixed(1);
  if (Math.abs(v) >= 1) return v.toFixed(3);
  if (Math.abs(v) >= 0.001) return (v * 1000).toFixed(2) + 'm';
  if (Math.abs(v) >= 0.000001) return (v * 1000000).toFixed(2) + 'μ';
  return v.toExponential(3);
}

// ============================================================
// 错误边界组件（防止子组件崩溃导致整页白屏）
// ============================================================
class SimPanelErrorBoundary extends React.Component<
  { children: React.ReactNode; fallbackTitle?: string },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: { children: React.ReactNode; fallbackTitle?: string }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: unknown): { hasError: boolean; errorMsg: string } {
    return {
      hasError: true,
      errorMsg: error instanceof Error ? error.message : String(error),
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '16px', textAlign: 'center', color: '#e74c3c',
          fontSize: 12, background: '#1a0a0a', borderRadius: 4,
          border: '1px solid #e74c3c33',
        }}>
          <div style={{ fontSize: 18, marginBottom: 6 }}>⚠️ 渲染异常</div>
          <div>{this.props.fallbackTitle || '图表渲染出错'}</div>
          <div style={{ color: '#888', marginTop: 4, fontSize: 11, fontFamily: 'monospace' }}>
            {this.state.errorMsg.slice(0, 120)}
          </div>
          <button
            onClick={() => this.setState({ hasError: false, errorMsg: '' })}
            style={{ marginTop: 8, padding: '2px 12px', background: '#e74c3c33', border: '1px solid #e74c3c66',
              color: '#e74c3c', borderRadius: 3, cursor: 'pointer', fontSize: 11 }}
          >
            重试
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// 安全包装器 HOC
const SafeRender: React.FC<{ children: React.ReactNode; fallbackTitle?: string }> =
  ({ children, fallbackTitle }) => (
    <SimPanelErrorBoundary fallbackTitle={fallbackTitle}>{children}</SimPanelErrorBoundary>
  );

// ============================================================
// Bode 图组件（AC 频率响应）— 带完整防御性编程
// ============================================================
const BodePlot: React.FC<{ acData: Array<{ frequency: number; magnitude: number; phase: number }> }> = ({ acData }) => {
  // 防御 1: 空/无效数据检查
  if (!acData || acData.length < 2) {
    return (
      <div style={{ color: '#555', fontSize: 12, textAlign: 'center', paddingTop: 20 }}>
        数据不足，需要至少 2 个频率扫描点（当前: {acData?.length ?? 0} 个）
      </div>
    );
  }

  const width = 580;
  const height = 180;
  const padL = 48;
  const padR = 12;
  const padT = 10;
  const padB = 24;
  const chartW = width - padL - padR;
  const chartH = (height - padT - padB) / 2 - 5;

  // 防御 2: 过滤掉非有限值
  const validData = acData.filter(d =>
    isFinite(d.frequency) && d.frequency > 0 &&
    isFinite(d.magnitude) && isFinite(d.phase)
  );

  if (validData.length < 2) {
    return (
      <div style={{ color: '#e74c3c', fontSize: 12, textAlign: 'center', paddingTop: 20 }}>
        AC 数据包含无效值（NaN/Inf），无法绘制 Bode 图
      </div>
    );
  }

  // 防御 3: 频率范围安全计算（避免除零和 log 负数）
  const freqs = validData.map(d => d.frequency);
  const minF = Math.min(...freqs);
  const maxF = Math.max(...freqs);
  const magRange = validData.map(d => d.magnitude);
  const minMag = Math.min(...magRange);
  const maxMag = Math.max(...magRange);
  const phaseRange = validData.map(d => d.phase);
  const minPhase = Math.min(...phaseRange);
  const maxPhase = Math.max(...phaseRange);

  // 如果频率范围太窄，人为扩展以避免除零
  const freqSpread = maxF - minF || maxF * 0.01;
  const effectiveMinF = minF - freqSpread * 0.001;
  const effectiveMaxF = maxF + freqSpread * 0.001;

  const safeLog10 = (v: number): number => {
    if (!isFinite(v) || v <= 0) return -30;
    return Math.log10(v);
  };

  const logMinF = safeLog10(effectiveMinF);
  const logMaxF = safeLog10(effectiveMaxF);
  const logSpread = logMaxF - logMinF || 1;

  const toX = (f: number) => padL + ((safeLog10(f) - logMinF) / logSpread) * chartW;
  const toYMag = (m: number) => padT + (1 - (m - minMag) / (maxMag - minMag || 1)) * chartH;
  const toYPhase = (p: number) => padT + chartH + 15 + (1 - (p - minPhase) / (maxPhase - minPhase || 1)) * chartH;

  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
      {/* 幅频图 */}
      <rect x={padL} y={padT} width={chartW} height={chartH} fill="#0a0a1a" rx={2} />
      <text x={padL - 3} y={padT + 10} textAnchor="end" fontSize={8} fill="#aaa">幅频 (dB)</text>
      {validData.map((d, i) => i > 0 && (
        <line key={`mag-${i}`}
          x1={toX(validData[i-1].frequency)} y1={toYMag(validData[i-1].magnitude)}
          x2={toX(d.frequency)} y2={toYMag(d.magnitude)}
          stroke="#27ae60" strokeWidth={1.5}
        />
      ))}

      {/* 相频图 */}
      <rect x={padL} y={padT + chartH + 15} width={chartW} height={chartH} fill="#0a0a1a" rx={2} />
      <text x={padL - 3} y={padT + chartH + 25} textAnchor="end" fontSize={8} fill="#aaa">相位 (°)</text>
      {validData.map((d, i) => i > 0 && (
        <line key={`phase-${i}`}
          x1={toX(validData[i-1].frequency)} y1={toYPhase(validData[i-1].phase)}
          x2={toX(d.frequency)} y2={toYPhase(d.phase)}
          stroke="#e74c3c" strokeWidth={1.5}
        />
      ))}

      {/* 频率轴标签 */}
      {[minF, minF * Math.pow(maxF / minF, 0.5), maxF].map((f, idx) => (
        <text key={`flabel-${idx}`} x={toX(f)} y={height - 5} textAnchor="middle" fontSize={8} fill="#555">
          {f >= 1e6 ? `${f/1e6}M` : f >= 1000 ? `${f/1000}k` : f >= 1 ? f.toFixed(0) : `${(f*1000).toFixed(0)}m`}Hz
        </text>
      ))}
    </svg>
  );
};

// ============================================================
// 瞬态分析图组件 — 多轨波形显示，跳过地网
// ============================================================
const NODE_COLORS = ['#3498db', '#e74c3c', '#27ae60', '#f39c12', '#9b59b6'];

const TransientChart: React.FC<{ transientData: Array<{ time: number; nodes: Record<string, number>; branches: Record<string, number> }> }> = ({ transientData }) => {
  // 防御 1: 空/无效数据
  if (!transientData || transientData.length < 2) {
    return (
      <div style={{ color: '#555', fontSize: 12, textAlign: 'center', paddingTop: 20 }}>
        瞬态数据不足（需要至少 2 个时间点，当前: {transientData?.length ?? 0} 个）
      </div>
    );
  }

  const width = 580;
  const padL = 48;
  const padR = 12;
  const padT = 10;
  const padB = 24;
  const chartW = width - padL - padR;

  // 防御 2: 安全提取时间范围
  const times = transientData.map(d => d.time).filter(t => isFinite(t));
  if (times.length === 0) {
    return (
      <div style={{ color: '#e74c3c', fontSize: 12, textAlign: 'center', paddingTop: 20 }}>
        瞬态数据无有效时间值
      </div>
    );
  }

  const minT = Math.min(...times);
  const maxT = Math.max(...times);
  const rangeT = maxT - minT || 1;

  // ====== 选择显示节点：跳过地网，优先显示非零电压节点 ======
  const allNodeIds = Object.keys(transientData[0]?.nodes || {});
  const signalNodeIds = allNodeIds.filter(id => !id.includes('gnd') && !id.includes('GND'));
  const displayNodeIds = signalNodeIds.length > 0 ? signalNodeIds : allNodeIds;

  if (displayNodeIds.length === 0) {
    return (
      <div style={{ color: '#e74c3c', fontSize: 12, textAlign: 'center', paddingTop: 20 }}>
        无信号节点电压数据
      </div>
    );
  }

  // 对每个候选节点检查是否有有效电压，并按最大电压变化排序
  const nodeRankings = displayNodeIds.map(nodeId => {
    const voltages = transientData.map(d => d.nodes[nodeId]).filter(v => isFinite(v));
    if (voltages.length === 0) return { nodeId, rank: -1, minV: 0, maxV: 0, voltages: [] as number[] };
    const minV = Math.min(...voltages);
    const maxV = Math.max(...voltages);
    const swing = maxV - minV;
    return { nodeId, rank: swing, minV, maxV, voltages };
  }).filter(n => n.rank >= 0).sort((a, b) => b.rank - a.rank);

  // 最多显示 5 个节点（按电压摆幅降序）
  const activeNodes = nodeRankings.slice(0, 5);

  if (activeNodes.length === 0) {
    return (
      <div style={{ color: '#e74c3c', fontSize: 12, textAlign: 'center', paddingTop: 20 }}>
        所有节点电压无变化
      </div>
    );
  }

  // 计算全局 Y 轴范围
  const globalMinV = Math.min(...activeNodes.map(n => n.minV));
  const globalMaxV = Math.max(...activeNodes.map(n => n.maxV));
  const rangeV = globalMaxV - globalMinV || 1; // 防止除零
  // Y 轴留 10% 边距
  const yMargin = Math.max(rangeV * 0.1, 0.1);
  const yMin = globalMinV - yMargin;
  const yMax = globalMaxV + yMargin;
  const yRange = yMax - yMin || 1;

  // 动态高度（每个节点一行）
  const rowH = 60;
  const legendH = 22;
  const height = legendH + activeNodes.length * rowH;
  const fullChartH = height - padT - padB;

  const toX = (t: number) => padL + ((t - minT) / rangeT) * chartW;

  // 生成短节点名（去掉前缀）
  const shortenNetName = (name: string): string => {
    // 去掉常见前缀
    return name
      .replace(/^net_/, '')
      .replace(/^__/, '')
      .substring(0, 14);
  };

  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
      {/* 图例 */}
      <rect x={padL} y={padT} width={chartW} height={legendH - 4} fill="#0a0a1a" rx={2} />
      {activeNodes.map((node, idx) => {
        const legendX = padL + 5 + idx * 130;
        return (
          <g key={`legend-${idx}`}>
            <rect x={legendX} y={padT + 4} width={10} height={6} fill={NODE_COLORS[idx % NODE_COLORS.length]} rx={1} />
            <text x={legendX + 13} y={padT + 10} fontSize={8} fill="#aaa">
              {shortenNetName(node.nodeId)} ({node.maxV.toFixed(2)}V)
            </text>
          </g>
        );
      })}
      <text x={padL + chartW - 5} y={padT + 10} textAnchor="end" fontSize={8} fill="#555">
        {transientData.length}点 | {(maxT*1000).toFixed(1)}ms
      </text>

      {/* 每个信号节点的子图 */}
      {activeNodes.map((node, nodeIdx) => {
        const y0 = padT + legendH + nodeIdx * rowH;
        const subH = rowH - 6;
        const localMinV = node.minV;
        const localMaxV = node.maxV;
        const localRange = localMaxV - localMinV || 1;
        const localMargin = Math.max(localRange * 0.15, 0.05);
        const lyMin = localMinV - localMargin;
        const lyRange = localMaxV - localMinV + 2 * localMargin || 1;
        const toY = (v: number) => y0 + (1 - (v - lyMin) / lyRange) * subH;

        return (
          <g key={`subplot-${nodeIdx}`}>
            {/* 背景 */}
            <rect x={padL} y={y0} width={chartW} height={subH} fill="#0a0a1a" rx={2} />

            {/* 节点名 */}
            <text x={padL - 3} y={y0 + subH / 2 + 3} textAnchor="end" fontSize={8} fill={NODE_COLORS[nodeIdx % NODE_COLORS.length]}>
              {shortenNetName(node.nodeId)}
            </text>

            {/* Y 轴刻度 */}
            <text x={padL + 3} y={y0 + 8} fontSize={7} fill="#444">{localMaxV.toFixed(1)}V</text>
            <text x={padL + 3} y={y0 + subH - 3} fontSize={7} fill="#444">{localMinV.toFixed(1)}V</text>

            {/* 信号波形 */}
            {node.voltages.map((v, i) => i > 0 && (
              <line key={`trans-${nodeIdx}-${i}`}
                x1={toX(transientData[i-1].time)}
                y1={toY(node.voltages[i-1])}
                x2={toX(transientData[i].time)}
                y2={toY(v)}
                stroke={NODE_COLORS[nodeIdx % NODE_COLORS.length]}
                strokeWidth={1.5}
                opacity={0.9}
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
};
