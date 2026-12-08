import Link from "next/link";

export default function ChatNotFound() {
  return (
    <main className="mx-auto flex min-h-[60dvh] max-w-3xl flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-semibold">Conversation not found</h1>
      <p className="text-sm text-muted-foreground">This chat may have been deleted, or you may not have access to it.</p>
      <Link href="/dashboard" className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">Back to dashboard</Link>
    </main>
  );
}
