import {
  CartesianGrid,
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

function ChartTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs shadow-lg">
      <p className="text-slate-400 mb-1.5">t = {Number(label).toFixed(2)}s</p>
      {payload.map((entry: any) => (
        <p key={entry.dataKey} style={{ color: entry.color }} className="leading-5">
          {entry.dataKey}:{' '}
          <span className="text-white font-medium">{Number(entry.value).toFixed(3)}</span>
        </p>
      ))}
    </div>
  );
}

export function DataPlot({ channels }: Props) {
  const dataBuffer = useLabStore((s) => s.dataBuffer);
  const experimentStatus = useLabStore((s) => s.experimentStatus);
  const latest = dataBuffer.at(-1)?.timestamp ?? 0;
  const windowed = dataBuffer.filter((p) => p.timestamp >= latest - WINDOW_SECONDS);

  return (
    <div className="bg-slate-800/50 border border-slate-700/60 rounded-xl p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Live Data</h3>
        {experimentStatus === 'running' && (
          <span className="flex items-center gap-1.5 text-xs font-semibold text-green-400 bg-green-400/10 px-2.5 py-1 rounded-full border border-green-400/20">
            <span
              className="w-1.5 h-1.5 rounded-full bg-green-400"
              style={{ animation: 'pulse-dot 1.4s ease-in-out infinite' }}
            />
            LIVE
          </span>
        )}
      </div>

      {dataBuffer.length === 0 ? (
        <div className="h-48 flex items-center justify-center text-slate-500 text-sm">
          Waiting for data…
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={windowed} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
            <XAxis
              dataKey="timestamp"
              type="number"
              domain={['auto', 'auto']}
              tickFormatter={(v: number) => `${v.toFixed(0)}s`}
              tick={{ fill: '#64748b', fontSize: 10 }}
              axisLine={{ stroke: '#1e293b' }}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: '#64748b', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              width={44}
              tickFormatter={(v: number) => v.toFixed(1)}
            />
            <Tooltip content={<ChartTooltip />} />
            <Legend
              wrapperStyle={{ fontSize: 11, color: '#64748b', paddingTop: 12 }}
              iconType="circle"
              iconSize={6}
            />
            {channels.map((ch, i) => (
              <Line
                key={ch}
                type="monotone"
                dataKey={ch}
                dot={false}
                stroke={COLORS[i % COLORS.length]}
                strokeWidth={2}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
