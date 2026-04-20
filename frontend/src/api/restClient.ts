import axios from "axios";
import { useAuthStore } from "../store/authStore";
import type { ExperimentInfo, NodeInfo } from "../types/messages";

const client = axios.create({ baseURL: `${import.meta.env.VITE_API_URL}/api` });

client.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export async function fetchNodes(): Promise<NodeInfo[]> {
  const res = await client.get<NodeInfo[]>("/nodes");
  return res.data;
}

export async function fetchExperiments(
  nodeId: string,
): Promise<ExperimentInfo[]> {
  const res = await client.get<ExperimentInfo[]>(
    `/nodes/${nodeId}/experiments`,
  );
  return res.data;
}
