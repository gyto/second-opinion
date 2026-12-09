import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { getUser } from "@/lib/session";

/** Server Component: reads the session cookie on the server, ships no JavaScript. */
export async function UserMenu() {
  const user = await getUser();
  if (!user) return null;
  return (
    <div className="flex items-center gap-3 text-sm">
      <Avatar className="size-7">
        <AvatarFallback className="text-xs">{user.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</AvatarFallback>
      </Avatar>
      <span>
        {user.name}
        {user.demo && <span className="text-muted-foreground ml-2">demo mode</span>}
      </span>
      {!user.demo && (
        <form action="/api/auth/logout" method="post">
          <Button variant="ghost" size="sm" type="submit">Sign out</Button>
        </form>
      )}
    </div>
  );
}
