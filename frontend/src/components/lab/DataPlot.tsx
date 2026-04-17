import {
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useLabStore } from '../../store/labStore';

const COLORS = ['#6366f1', '#22d3ee', '#f59e0b', '#34d399', '#f43f5e'];
const WINDOW_SECONDS = 30;

interface Props {
  channels: string[];
}

export function DataPlot({ channels }: Props) {
  const dataBuffer = useLabStore((s) => s.dataBuffer);
  const latest = dataBuffer.at(-1)?.timestamp ?? 0;
  const windowed = dataBuffer.filter((p) => p.timestamp >= latest - WINDOW_SECONDS);

  return (
    <div className="bg-slate-800 rounded-xl p-4">
      <h3 className="text-sm font-semibold text-slate-300 mb-3">Live Data</h3>
      {dataBuffer.length === 0 ? (
        <div className="h-48 flex items-center justify-center text-slate-500 text-sm">
          Waiting for data…
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={windowed} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
            <XAxis
              dataKey="timestamp"
              type="number"
              domain={['auto', 'auto']}
              tickFormatter={(v: number) => `${v.toFixed(1)}s`}
              tick={{ fill: '#94a3b8', fontSize: 11 }}
              stroke="#475569"
            />
            <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} stroke="#475569" width={48} />
            <Tooltip
              contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
              labelFormatter={(v) => `t = ${Number(v).toFixed(2)}s`}
              labelStyle={{ color: '#cbd5e1' }}
            />
            <Legend wrapperStyle={{ fontSize: 12, color: '#94a3b8' }} />
            {channels.map((ch, i) => (
              <Line
                key={ch}
                type="monotone"
                dataKey={ch}
                dot={false}
                stroke={COLORS[i % COLORS.length]}
                strokeWidth={1.5}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
