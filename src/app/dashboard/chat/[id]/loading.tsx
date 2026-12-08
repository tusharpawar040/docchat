export default function ChatLoading() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-5 p-6" aria-label="Loading conversation" role="status">
      <span className="sr-only">Loading your conversation…</span>
      <div className="h-8 w-48 animate-pulse rounded bg-muted" />
      <div className="mt-12 h-24 w-3/4 animate-pulse self-start rounded-2xl bg-muted" />
      <div className="h-32 w-4/5 animate-pulse self-end rounded-2xl bg-muted" />
      <div className="mt-auto h-14 animate-pulse rounded-lg bg-muted" />
    </main>
  );
}
