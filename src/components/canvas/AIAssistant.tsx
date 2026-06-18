import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Button, Input, Alert } from 'tdesign-react';
import { SendIcon, ClearIcon, AddIcon } from 'tdesign-icons-react';
import { analyzeCircuit, generateSimulationAnalysis } from '../../circuit/simulator';
import type { CircuitDiagram, SimulationResult } from '../../types';

interface CircuitAction {
  type: 'add_component' | 'add_wire' | 'clear_all' | 'analyze';
  label: string;
  payload?: {
    ref?: string;
    componentType?: string;
    x?: number;
    y?: number;
    properties?: Record<string, unknown>;
    fromRef?: string;
    fromPort?: string;
    toRef?: string;
    toPort?: string;
  };
}

interface AIMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: CircuitAction[];
  timestamp: number;
}

interface AIAssistantProps {
  diagram: CircuitDiagram;
  simulationResult: SimulationResult | null;
  analysisResult: {
    errors?: Array<{ componentId?: string; message: string }>;
    summary?: string;
    hasGround?: boolean;
    hasSource?: boolean;
  } | null;
  onApplyActions: (actions: CircuitAction[]) => void;
  onRunAnalysis: () => void;
  onAutoConnect?: () => void;
  onClearDiagram?: () => void;
}

const QUICK_PROMPTS = [
  { label: '生成分压器电路', prompt: '生成一个简单的分压器电路，使用两个1kΩ电阻将5V分为2.5V' },
  { label: 'LED限流电路', prompt: '生成一个LED限流电路，5V电源通过220Ω电阻连接LED' },
  { label: '分析当前电路', prompt: '分析当前电路，找出潜在问题并给出优化建议' },
  { label: 'RC滤波器', prompt: '生成一个RC低通滤波器电路，1kΩ电阻和1μF电容' },
];

export const AIAssistant: React.FC<AIAssistantProps> = ({
  diagram,
  simulationResult,
  analysisResult,
  onApplyActions,
  onRunAnalysis,
  onAutoConnect,
  onClearDiagram,
}) => {
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // 实时分析数据 —— 随 diagram 变化自动更新，无需手动触发
  const liveAnalysis = useMemo(() => analyzeCircuit(diagram), [diagram]);

  // 深度仿真分析 —— 随仿真结果变化自动更新
  const simAnalysis = useMemo(() => generateSimulationAnalysis(diagram, simulationResult), [diagram, simulationResult]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // 解析电路 actions（本地关键词匹配）
  const parseCircuitActions = useCallback((text: string): CircuitAction[] => {
    const lower = text.toLowerCase();
    const actions: CircuitAction[] = [];

    // 分压器
    if (lower.includes('分压') || lower.includes('voltage divider')) {
      actions.push(
        { type: 'add_component', label: '添加 5V 电压源 V1', payload: { ref: 'V1', componentType: 'voltage_source', x: 100, y: 160, properties: { voltage: 5 } } },
        { type: 'add_component', label: '添加电阻 R1(1kΩ)', payload: { ref: 'R1', componentType: 'resistor', x: 260, y: 100, properties: { resistance: 1000 } } },
        { type: 'add_component', label: '添加电阻 R2(1kΩ)', payload: { ref: 'R2', componentType: 'resistor', x: 260, y: 220, properties: { resistance: 1000 } } },
        { type: 'add_component', label: '添加 GND', payload: { ref: 'GND1', componentType: 'ground', x: 380, y: 280 } },
        { type: 'add_wire', label: 'V1+ → R1左', payload: { fromRef: 'V1', fromPort: 'positive', toRef: 'R1', toPort: 'left' } },
        { type: 'add_wire', label: 'R1右 → R2左', payload: { fromRef: 'R1', fromPort: 'right', toRef: 'R2', toPort: 'left' } },
        { type: 'add_wire', label: 'R2右 → V1-', payload: { fromRef: 'R2', fromPort: 'right', toRef: 'V1', toPort: 'negative' } },
        { type: 'add_wire', label: 'V1- → GND', payload: { fromRef: 'V1', fromPort: 'negative', toRef: 'GND1', toPort: 'top' } },
      );
    }
    // LED 电路
    else if (lower.includes('led') || lower.includes('发光')) {
      actions.push(
        { type: 'add_component', label: '添加 5V 电压源 V1', payload: { ref: 'V1', componentType: 'voltage_source', x: 100, y: 150, properties: { voltage: 5 } } },
        { type: 'add_component', label: '添加电阻 R1(220Ω)', payload: { ref: 'R1', componentType: 'resistor', x: 220, y: 150, properties: { resistance: 220 } } },
        { type: 'add_component', label: '添加 LED D1', payload: { ref: 'D1', componentType: 'led', x: 340, y: 150 } },
        { type: 'add_component', label: '添加 GND', payload: { ref: 'GND1', componentType: 'ground', x: 460, y: 200 } },
        { type: 'add_wire', label: 'V1+ → R1', payload: { fromRef: 'V1', fromPort: 'positive', toRef: 'R1', toPort: 'left' } },
        { type: 'add_wire', label: 'R1 → LED', payload: { fromRef: 'R1', fromPort: 'right', toRef: 'D1', toPort: 'positive' } },
        { type: 'add_wire', label: 'LED → V1-', payload: { fromRef: 'D1', fromPort: 'negative', toRef: 'V1', toPort: 'negative' } },
        { type: 'add_wire', label: 'V1- → GND', payload: { fromRef: 'V1', fromPort: 'negative', toRef: 'GND1', toPort: 'top' } },
      );
    }
    // RC 滤波
    else if (lower.includes('rc') || lower.includes('滤波')) {
      actions.push(
        { type: 'add_component', label: '添加 5V 电压源 V1', payload: { ref: 'V1', componentType: 'voltage_source', x: 100, y: 150, properties: { voltage: 5 } } },
        { type: 'add_component', label: '添加电阻 R1(1kΩ)', payload: { ref: 'R1', componentType: 'resistor', x: 220, y: 150, properties: { resistance: 1000 } } },
        { type: 'add_component', label: '添加电容 C1(1μF)', payload: { ref: 'C1', componentType: 'capacitor', x: 340, y: 150, properties: { capacitance: 1e-6 } } },
        { type: 'add_component', label: '添加 GND', payload: { ref: 'GND1', componentType: 'ground', x: 340, y: 250 } },
        { type: 'add_wire', label: 'V1+ → R1', payload: { fromRef: 'V1', fromPort: 'positive', toRef: 'R1', toPort: 'left' } },
        { type: 'add_wire', label: 'R1 → C1', payload: { fromRef: 'R1', fromPort: 'right', toRef: 'C1', toPort: 'top' } },
        { type: 'add_wire', label: 'C1 → V1-', payload: { fromRef: 'C1', fromPort: 'bottom', toRef: 'V1', toPort: 'negative' } },
        { type: 'add_wire', label: 'C1 → GND', payload: { fromRef: 'C1', fromPort: 'bottom', toRef: 'GND1', toPort: 'top' } },
      );
    }
    // 分析
    else if (lower.includes('分析') || lower.includes('analysis')) {
      actions.push({ type: 'analyze', label: '分析当前电路', payload: {} });
    }

    return actions;
  }, []);

  const handleSend = async () => {
    if (!inputValue.trim() || isLoading) return;

    const currentInput = inputValue; // 保存输入值，供后续使用

    // 如果是分析类查询，优先使用本地实时分析结果，不依赖可能过时的AI历史上下文
    const isAnalysisQuery = currentInput.includes('分析') || currentInput.includes('analysis') || currentInput.includes('评价');

    const userMessage: AIMessage = {
      id: Date.now().toString(),
      role: 'user',
      content: currentInput,
      timestamp: Date.now(),
    };
    setMessages(prev => [...prev, userMessage]);
    setInputValue('');
    setIsLoading(true);

    // 分析查询：基于仿真结果进行深度分析（如有），否则使用基础拓扑分析
    if (isAnalysisQuery) {
      // 优先使用仿真结果进行深度分析
      if (simulationResult && simulationResult.success) {
        const deepAnalysis = generateSimulationAnalysis(diagram, simulationResult);
        if (deepAnalysis) {
          const lines: string[] = [];
          lines.push('');
          lines.push(`## 🔬 深度仿真分析报告`);
          lines.push('');
          lines.push(`**电路类型:** ${deepAnalysis.functionType}`);
          lines.push('');
          lines.push(`**节点电压分析:**`);
          deepAnalysis.nodeAnalysis.forEach(n => lines.push(`  • ${n}`));
          lines.push('');
          lines.push(`**支路分析:**`);
          deepAnalysis.branchAnalysis.forEach(b => lines.push(`  • ${b}`));
          lines.push('');
          lines.push(`**功率:** ${deepAnalysis.powerBudget}`);
          
          if (deepAnalysis.issues.length > 0) {
            lines.push('');
            lines.push('**⚠️ 发现的问题:**');
            deepAnalysis.issues.forEach(i => lines.push(`  ❌ ${i}`));
          }
          
          if (deepAnalysis.recommendations.length > 0) {
            lines.push('');
            lines.push('**💡 建议:**');
            deepAnalysis.recommendations.forEach(r => lines.push(`  ✅ ${r}`));
          }

          const analysisContent = lines.join('\n');
          const assistantMessage: AIMessage = {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            content: `基于仿真结果的深度电路分析：\n${analysisContent}`,
            timestamp: Date.now(),
          };
          setMessages(prev => [...prev, assistantMessage]);
          onRunAnalysis();
          setIsLoading(false);
          return;
        }
      }

      // 无仿真数据时回退到基础拓扑分析
      const localAnalysis = analyzeCircuit(diagram);
      const statusLines = [
        `当前电路包含 ${localAnalysis.componentCount} 个元件，${localAnalysis.wireCount} 条导线。`,
        localAnalysis.hasGround ? '✅ 已正确接地' : '❌ 缺少接地节点',
        localAnalysis.hasSource ? '✅ 已设置激励源' : '❌ 缺少激励源（电压源/电流源）',
      ];

      if (localAnalysis.errors.length > 0) {
        statusLines.push('', '发现的问题：');
        localAnalysis.errors.forEach(e => {
          statusLines.push(`${e.severity === 'error' ? '❌' : '⚠️'} ${e.message}`);
        });
      }

      if (localAnalysis.suggestions.length > 0) {
        statusLines.push('', '优化建议：');
        localAnalysis.suggestions.forEach(s => {
          statusLines.push(`💡 ${s}`);
        });
      }

      if (simulationResult && simulationResult.success) {
        statusLines.push('', '💡 提示：点击"运行仿真"后再次分析，可获取电压/电流/功率等详细数据');
      }

      const analysisContent = statusLines.join('\n');
      const assistantMessage: AIMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `基于当前电路的实时分析结果：\n\n${analysisContent}`,
        timestamp: Date.now(),
      };
      setMessages(prev => [...prev, assistantMessage]);
      onRunAnalysis(); // 同时更新外部的 analysisResult
      setIsLoading(false);
      return;
    }

    try {
      // 调用后端 AI API（非分析类查询，包括电路生成等）
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: currentInput,
          circuitJson: JSON.stringify(diagram),
          simulationJson: simulationResult ? JSON.stringify(simulationResult) : undefined,
        }),
      });

      let assistantContent = '';
      let actions: CircuitAction[] = [];

      if (response.ok) {
        const data = await response.json();
        assistantContent = data.reply || '收到你的电路需求，正在为你生成...';
        // 优先使用后端 AI 返回的 actions
        if (data.actions && Array.isArray(data.actions) && data.actions.length > 0) {
          actions = data.actions;
          console.log('[AI] 使用 AI 生成的 actions:', actions.length, '个');
        } else {
          // AI 没有返回 actions，fallback 到本地关键词匹配
          actions = parseCircuitActions(currentInput);
          console.log('[AI] AI 未返回 actions，使用本地匹配');
        }
      } else {
        // 后端返回错误（如未配置 API Key），使用本地 fallback
        const data = await response.json().catch(() => ({}));
        assistantContent = data.reply || '（本地模式）正在为你生成电路...';
        actions = parseCircuitActions(currentInput);
      }

      const assistantMessage: AIMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: assistantContent,
        actions: actions.length > 0 ? actions : undefined,
        timestamp: Date.now(),
      };
      setMessages(prev => [...prev, assistantMessage]);

      // 如果是分析请求，自动运行分析
      if (currentInput.includes('分析')) {
        onRunAnalysis();
      }
    } catch (error) {
      // 网络错误，使用本地模式
      const errorMessage: AIMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: '（网络错误，启用本地模式）正在为你生成电路...',
        actions: parseCircuitActions(currentInput),
        timestamp: Date.now(),
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleApplyAction = (action: CircuitAction) => {
    if (action.type === 'analyze') {
      // 分析请求直接触发分析，不走 applyAIActions
      onRunAnalysis();
    } else {
      onApplyActions([action]);
    }
  };

  const handleQuickPrompt = (prompt: string) => {
    setInputValue(prompt);
  };

  // 实时分析 —— 从 liveAnalysis 中提取警告信息
  const warnings = liveAnalysis.errors.filter(e => e.severity === 'warning');
  const errors = liveAnalysis.errors.filter(e => e.severity === 'error');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#f8f9fa' }}>
      {/* 头部 */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '12px 16px',
        background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        color: '#fff',
        borderRadius: '0 0 12px 12px',
      }}>
        <span style={{ fontWeight: 600, fontSize: 14 }}>🤖 AI 辅助设计</span>
        <div style={{ display: 'flex', gap: 8 }}>
          {onAutoConnect && (
            <Button size="small" theme="light" variant="outline" onClick={onAutoConnect} style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.5)' }}>
              自动连线
            </Button>
          )}
          {onClearDiagram && (
            <Button size="small" theme="light" variant="outline" onClick={onClearDiagram} style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.5)' }}>
              清空画布
            </Button>
          )}
        </div>
      </div>

      {/* 警告信息 */}
      {warnings.length > 0 && (
        <div style={{ padding: '8px 12px' }}>
          <Alert theme="warning" message={`⚠️ ${warnings.length}个警告：${warnings[0].message}`} />
        </div>
      )}
      {errors.length > 0 && warnings.length === 0 && (
        <div style={{ padding: '8px 12px' }}>
          <Alert theme="error" message={`❌ ${errors.length}个问题：${errors[0].message}`} />
        </div>
      )}

      {/* 消息列表 */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px' }}>
        {messages.map(msg => (
          <div key={msg.id} style={{ marginBottom: 16 }}>
            {/* 用户消息 */}
            {msg.role === 'user' && (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <div style={{
                  maxWidth: '85%',
                  padding: '10px 14px',
                  background: '#0052d9',
                  color: '#fff',
                  borderRadius: '16px 16px 4px 16px',
                  fontSize: 13,
                  lineHeight: 1.5,
                  wordBreak: 'break-word',
                }}>
                  {msg.content}
                </div>
              </div>
            )}

            {/* AI 消息 */}
            {msg.role === 'assistant' && (
              <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                <div style={{ maxWidth: '95%' }}>
                  <div style={{
                    padding: '10px 14px',
                    background: '#fff',
                    border: '1px solid #e8e8e8',
                    borderRadius: '16px 16px 16px 4px',
                    fontSize: 13,
                    lineHeight: 1.5,
                    color: '#333',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
                    marginBottom: msg.actions && msg.actions.length > 0 ? 8 : 0,
                  }}>
                    {msg.content}
                  </div>

                  {/* Action 按钮 */}
                  {msg.actions && msg.actions.map((action, idx) => (
                    <Button
                      key={idx}
                      size="small"
                      theme="primary"
                      icon={<AddIcon />}
                      onClick={() => handleApplyAction(action)}
                      style={{
                        marginTop: 6,
                        marginRight: 8,
                        background: '#7c3aed',
                        borderColor: '#7c3aed',
                      }}
                    >
                      {action.type === 'add_component' ? '应用：' + action.label :
                       action.type === 'add_wire' ? '应用：连线' :
                       action.type === 'analyze' ? '运行分析' : '应用'}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}

        {/* 实时分析报告 —— 随画布和仿真结果变化自动更新 */}
        <div style={{
          background: '#fff',
          borderRadius: 12,
          padding: 12,
          marginTop: 8,
          boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
          border: '1px solid #e8e8e8',
        }}>
          {simAnalysis ? (
            <>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, color: '#7c3aed' }}>
                📊 仿真深度分析：
              </div>
              <div style={{ fontSize: 12, color: '#666', lineHeight: 1.6 }}>
                <div style={{ fontWeight: 500, color: '#333', marginBottom: 4 }}>{simAnalysis.functionType}</div>
                <div style={{ color: '#888', fontSize: 11, marginBottom: 8 }}>{simAnalysis.summary}</div>
                {simAnalysis.nodeAnalysis.slice(0, 4).map((n, i) => (
                  <div key={i}>🔹 {n}</div>
                ))}
                {simAnalysis.branchAnalysis.slice(0, 3).map((b, i) => (
                  <div key={i}>⚡ {b}</div>
                ))}
                <div style={{ marginTop: 4, fontWeight: 500 }}>🔋 {simAnalysis.powerBudget}</div>
                {simAnalysis.issues.length > 0 && (
                  <div style={{ marginTop: 8, color: '#dc2626', fontWeight: 500 }}>
                    ⚠️ {simAnalysis.issues.length} 个问题需关注
                  </div>
                )}
                {simAnalysis.recommendations.length > 0 && (
                  <div style={{ marginTop: 4, color: '#16a34a', fontWeight: 500 }}>
                    💡 {simAnalysis.recommendations.length} 条优化建议
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, color: '#333' }}>
                📊 实时电路分析：
              </div>
              <div style={{ fontSize: 12, color: '#666', lineHeight: 1.6 }}>
                <div>📋 统计：{liveAnalysis.componentCount} 个元件，{liveAnalysis.wireCount} 条导线</div>
                <div style={{ marginTop: 4 }}>
                  {liveAnalysis.hasGround ? '✅' : '❌'} 接地节点：{liveAnalysis.hasGround ? '已设置' : '未设置'}
                </div>
                <div>
                  {liveAnalysis.hasSource ? '✅' : '❌'} 激励源：{liveAnalysis.hasSource ? '已设置' : '未设置'}
                </div>
                {liveAnalysis.errors.length > 0 && (
                  <div style={{ marginTop: 8, color: '#dc2626' }}>
                    ⚠️ 发现 {liveAnalysis.errors.length} 个问题
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div ref={messagesEndRef} />
      </div>

      {/* 快捷提示词 */}
      <div style={{
        display: 'flex',
        gap: 8,
        padding: '8px 12px',
        borderTop: '1px solid #e8e8e8',
        flexWrap: 'wrap',
        background: '#fff',
      }}>
        {QUICK_PROMPTS.map(p => (
          <Button
            key={p.label}
            size="small"
            variant="outline"
            onClick={() => handleQuickPrompt(p.prompt)}
            style={{ fontSize: 12 }}
          >
            {p.label}
          </Button>
        ))}
      </div>

      {/* 输入区域 */}
      <div style={{
        display: 'flex',
        gap: 8,
        padding: '12px',
        background: '#fff',
        borderTop: '1px solid #e8e8e8',
      }}>
        <Input
          value={inputValue}
          onChange={(val: string) => setInputValue(val)}
          onEnter={handleSend}
          placeholder="描述你想要的电路...(Enter 发送)"
          style={{ flex: 1 }}
        />
        <Button
          theme="primary"
          icon={<SendIcon />}
          onClick={handleSend}
          loading={isLoading}
        >
          发送
        </Button>
      </div>
    </div>
  );
};
