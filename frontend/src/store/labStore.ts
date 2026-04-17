import { create } from 'zustand';
import type { ExperimentInfo, NodeInfo } from '../types/messages';

export type DataPoint = Record<string, number>;
export type SessionStatus = 'disconnected' | 'connecting' | 'claimed' | 'error';
export type ExperimentStatus = 'idle' | 'running';

const MAX_BUFFER = 500;

interface LabState {
  nodes: NodeInfo[];
  selectedNodeId: string | null;
  experiments: ExperimentInfo[];
  selectedExperiment: ExperimentInfo | null;
  sessionStatus: SessionStatus;
  sessionError: string | null;
  experimentStatus: ExperimentStatus;
  dataBuffer: DataPoint[];

  setNodes: (nodes: NodeInfo[]) => void;
  setSelectedNodeId: (id: string | null) => void;
  setExperiments: (exps: ExperimentInfo[]) => void;
  setSelectedExperiment: (exp: ExperimentInfo | null) => void;
  setSessionStatus: (s: SessionStatus) => void;
  setSessionError: (err: string | null) => void;
  setExperimentStatus: (s: ExperimentStatus) => void;
  appendData: (point: DataPoint) => void;
  clearData: () => void;
}

export const useLabStore = create<LabState>((set) => ({
  nodes: [],
  selectedNodeId: null,
  experiments: [],
  selectedExperiment: null,
  sessionStatus: 'disconnected',
  sessionError: null,
  experimentStatus: 'idle',
  dataBuffer: [],

  setNodes: (nodes) => set({ nodes }),
  setSelectedNodeId: (id) => set({ selectedNodeId: id }),
  setExperiments: (experiments) => set({ experiments }),
  setSelectedExperiment: (exp) => set({ selectedExperiment: exp, dataBuffer: [] }),
  setSessionStatus: (sessionStatus) => set({ sessionStatus }),
  setSessionError: (sessionError) => set({ sessionError }),
  setExperimentStatus: (experimentStatus) => set({ experimentStatus }),
  appendData: (point) =>
    set((s) => ({
      dataBuffer:
        s.dataBuffer.length >= MAX_BUFFER
          ? [...s.dataBuffer.slice(1), point]
          : [...s.dataBuffer, point],
    })),
  clearData: () => set({ dataBuffer: [] }),
}));
