interface Props {
  className?: string;
}

export function Skeleton({ className = '' }: Props) {
  return <div className={`bg-slate-800 rounded-lg animate-pulse ${className}`} />;
}
