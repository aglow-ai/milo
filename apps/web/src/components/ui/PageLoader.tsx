export function PageLoader() {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <div className="flex items-center gap-2.5 text-[13px]" style={{ color: 'var(--text-muted)' }}>
        <span
          className="h-2 w-2 rounded-full animate-pulse"
          style={{ background: 'var(--accent)' }}
        />
        加载中...
      </div>
    </div>
  );
}
