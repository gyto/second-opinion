import { Button } from "@/components/ui/button";
import { getUser } from "@/lib/session";

/** Server Component: reads the session cookie on the server, ships no JavaScript. */
export async function UserMenu() {
  const user = await getUser();
  if (!user) return null;
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="text-muted-foreground">
        {user.name}
        {user.demo && <span className="ml-1">(demo mode)</span>}
      </span>
      {!user.demo && (
        <form action="/api/auth/logout" method="post">
          <Button variant="outline" size="sm" type="submit">Sign out</Button>
        </form>
      )}
    </div>
  );
}
