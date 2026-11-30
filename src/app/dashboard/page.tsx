import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { logout } from "@/app/login/actions";

export const instant = false;

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <div><h1 className="text-3xl font-semibold">Your documents</h1><p className="mt-2 text-sm text-muted-foreground">Signed in as {user.email}</p></div>
        <form action={logout}><Button type="submit" variant="outline">Log out</Button></form>
      </header>
    </main>
  );
}
