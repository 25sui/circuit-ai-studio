/**
 * 类型定义
 */

export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions';

export interface Model {
  modelId: string;
  name: string;
  description?: string;
}

export interface ToolCall {
  id: string;
  name: string;
  input?: Record<string, unknown>;
  status: 'running' | 'completed' | 'error';
  result?: string;
  isError?: boolean;
}

/**
 * 内容块类型 - 支持文字和工具调用按顺序排列
 */
export type ContentBlock = 
  | { type: 'text'; text: string }
  | { type: 'tool_use'; toolCall: ToolCall };

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  timestamp: Date;
  isStreaming?: boolean;
  toolCalls?: ToolCall[];
  contentBlocks?: ContentBlock[];
}

export interface Session {
  id: string;
  title: string;
  model: string;
  agentId?: string;
  cwd?: string;
  permissionMode?: PermissionMode;
  createdAt: Date;
  messages: Message[];
}

export interface CustomAgent {
  id: string;
  name: string;
  description?: string;
  systemPrompt: string;
  icon?: string;
  color?: string;
  permissionMode?: PermissionMode;
  createdAt: Date;
  updatedAt: Date;
}

export type Agent = CustomAgent;

export type Theme = 'light' | 'dark';

export interface PermissionRequest {
  requestId: string;
  toolUseId: string;
  toolName: string;
  input: Record<string, unknown>;
  sessionId: string;
  timestamp: number;
}

export interface PermissionResponse {
  requestId: string;
  behavior: 'allow' | 'deny';
  message?: string;
}

// ============================================================
// 电路仿真类型定义
// ============================================================

export type ComponentType =
  | 'resistor'
  | 'capacitor'
  | 'inductor'
  | 'voltage_source'
  | 'current_source'
  | 'ground'
  | 'wire'
  | 'led'
  | 'diode'
  | 'transistor_npn'
  | 'transistor_pnp'
  | 'op_amp'
  | 'switch'
  | 'voltmeter'
  | 'ammeter'
  // 新增元器件
  | 'transformer'
  | 'vcvs'        // 电压控制电压源
  | 'ccvs'        // 电流控制电压源
  | 'vccs'        // 电压控制电流源
  | 'cccs'        // 电流控制电流源
  | 'nmos'        // N沟道 MOSFET
  | 'pmos'        // P沟道 MOSFET
  | 'relay';       // 继电器

export interface ComponentProperties {
  resistance?: number;       // Ω
  capacitance?: number;      // F
  inductance?: number;       // H
  voltage?: number;          // V
  current?: number;          // A
  frequency?: number;        // Hz
  label?: string;
  unit?: string;
  // 变压器
  turns_ratio?: number;      // 匝数比 Np/Ns
  mutual_inductance?: number; // 互感 H
  // 受控源
  gain?: number;             // 增益
  control_voltage?: number;  // 控制电压（VCVS/VCCS）
  control_current?: number;  // 控制电流（CCVS/CCCS）
  // MOSFET
  vth?: number;             // 阈值电压 V
  kp?: number;              // 跨导参数 A/V^2
  // 继电器
  coil_voltage?: number;    // 线圈电压 V
  is_closed?: boolean;       // 触点是否闭合
  // AC 小信号分析
  acAmplitude?: number;     // AC 幅值 V/A
  acPhase?: number;         // AC 相位 度
  [key: string]: unknown;
}

export interface CircuitComponent {
  id: string;
  type: ComponentType;
  label: string;
  x: number;
  y: number;
  rotation: number;
  properties: ComponentProperties;
  ports: Port[];
}

export interface Port {
  id: string;
  componentId: string;
  name: string;       // '+', '-', 'A', 'K', etc.
  x: number;         // relative to component
  y: number;
  connected: boolean;
}

export interface CircuitWire {
  id: string;
  sourceComponentId: string;
  sourcePortId: string;
  targetComponentId: string;
  targetPortId: string;
  points: Array<{ x: number; y: number }>;
}

export interface CircuitDiagram {
  id: string;
  name: string;
  components: CircuitComponent[];
  wires: CircuitWire[];
  createdAt: Date;
  updatedAt: Date;
}

// ============================================================
// 仿真结果类型
// ============================================================

export interface SimulationNode {
  id: string;
  voltage: number;
}

export interface SimulationBranch {
  id: string;
  current: number;
  power: number;
}

export interface WaveformPoint {
  time: number;
  value: number;
}

export interface WaveformData {
  label: string;
  unit: string;
  color: string;
  points: WaveformPoint[];
}

export interface SimulationResult {
  success: boolean;
  errorMessage?: string;
  nodes: SimulationNode[];
  branches: SimulationBranch[];
  waveforms: WaveformData[];
  totalPower: number;
  simulationTime: number; // ms
  // AC 分析结果
  acData?: Array<{
    frequency: number;
    magnitude: number;  // dB
    phase: number;      // 度
  }>;
  // 瞬态分析结果
  transientData?: Array<{
    time: number;
    nodes: Record<string, number>;
    branches: Record<string, number>;
  }>;
}

// ============================================================
// AI 消息扩展类型
// ============================================================
export interface AICircuitAction {
  type: 'add_component' | 'remove_component' | 'add_wire' | 'remove_wire' | 'update_property' | 'clear_all';
  label: string;
  payload: AICircuitPayload;
}

export type AICircuitPayload =
  | AICAddComponentPayload
  | AICAddWirePayload
  | AICClearAllPayload
  | Record<string, unknown>;

export interface AICAddComponentPayload {
  ref?: string;                 // 唯一标识符（如 "V1", "R1"），用于 add_wire 引用
  componentType: string;
  x?: number;
  y?: number;
  properties?: Record<string, number>;
}

export interface AICAddWirePayload {
  fromRef: string;              // 引用 add_component 中设置的 ref
  fromPort: string;             // 该元件的端口名
  toRef: string;                // 引用 add_component 中设置的 ref
  toPort: string;               // 该元件的端口名
}

export interface AICClearAllPayload {
  // no extra fields
}

export interface AIAnalysisResult {
  hasGround: boolean;
  hasSource: boolean;
  componentCount: number;
  wireCount: number;
  errors: Array<{ severity: 'error' | 'warning'; message: string; componentId?: string }>;
  suggestions: string[];
  optimizations?: string[];
}
