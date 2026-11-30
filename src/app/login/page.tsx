import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login, signup } from "./actions";

export const instant = false;

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; message?: string }> }) {
  const { error, message } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <Card className="w-full max-w-md">
        <CardHeader><CardTitle className="text-2xl">Welcome to DocChat</CardTitle></CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4">
            {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
            {message && <p className="text-sm text-green-700" role="status">{message}</p>}
            <div className="flex flex-col gap-2"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" autoComplete="email" required /></div>
            <div className="flex flex-col gap-2"><Label htmlFor="password">Password</Label><Input id="password" name="password" type="password" minLength={6} autoComplete="current-password" required /></div>
            <Button formAction={login} type="submit">Log in</Button>
            <Button formAction={signup} type="submit" variant="outline">Sign up</Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
