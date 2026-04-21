interface Props {
  status: 'idle' | 'in_use';
}

export function StatusDot({ status }: Props) {
  const base = 'w-2 h-2 rounded-full shrink-0';
  if (status === 'idle') {
    return (
      <span
        className={`${base} bg-green-400`}
        style={{ animation: 'pulse-dot 1.4s ease-in-out infinite' }}
      />
    );
  }
  return <span className={`${base} bg-amber-400`} />;
}
