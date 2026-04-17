// REST response types
export interface NodeInfo {
  node_id: string;
  hardware_type: string;
  status: 'idle' | 'in_use';
  last_seen: number;
}

export interface ParamSchema {
  type: 'float' | 'int';
  min: number;
  max: number;
  default: number;
  label: string;
}

export interface ExperimentInfo {
  name: string;
  display_name: string;
  data_channels: string[];
  params_schema: Record<string, ParamSchema>;
}

// Server → Client WebSocket messages
export type ServerMessage =
  | { type: 'session_claimed'; node_id: string }
  | { type: 'node_disconnected' }
  | { type: 'experiment_data'; payload: Record<string, number> }
  | { type: 'experiment_event'; event: 'started' | 'stopped' | 'error'; message?: string }
  | { type: 'error'; message: string };

// Client → Server WebSocket messages
export type ClientMessage =
  | { type: 'cmd_start_experiment'; experiment_name: string; params: Record<string, number> }
  | { type: 'cmd_stop_experiment' };
