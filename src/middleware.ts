import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isDemoAllowed, isLiveMode, supabaseConfig } from "@/lib/env";

const PUBLIC_PATHS = ["/sign-in", "/onboarding"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // Static form and offline shell only. Session, projects and uploads require /dprs/sync.
  if (["/offline-dpr/entry.html", "/offline-dpr/entry.js", "/offline-dpr/worker.js"].includes(pathname)
      && (req.method === "GET" || req.method === "HEAD")) return NextResponse.next();
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();

  const toSignIn = () => {
    const url = req.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
    return NextResponse.redirect(url);
  };

  if (!isLiveMode) {
    return isDemoAllowed && req.cookies.get("rb_demo") ? NextResponse.next() : toSignIn();
  }

  // Live mode: refresh the Supabase session cookie and require a verified user.
  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(supabaseConfig.url, supabaseConfig.anonKey, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  return data.user ? res : toSignIn();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|webmanifest)$).*)"] };
