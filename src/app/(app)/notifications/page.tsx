import "server-only";
import { requireSession } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DemoNotice, EmptyState, PageHeader, Panel, Pill } from "@/components/ui";
import { NotificationReadForm } from "../operations/OperationForms";

type NotificationRow = {
  id: string;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
};

export default async function NotificationsPage() {
  const s = await requireSession();
  let rows: NotificationRow[] = [];
  if (s.mode === "live") {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("notifications")
      .select("id,title,body,link,read_at,created_at")
      .eq("user_id", s.user.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error("Notifications could not be loaded.");
    rows = data ?? [];
  }

  return (
    <>
      <PageHeader title="Notifications" subtitle="Your project, approval and operational updates." />
      {s.mode === "demo" && <DemoNotice>Notification persistence is live-database only.</DemoNotice>}
      <Panel>
        {rows.length === 0 ? (
          <EmptyState title="No notifications">You are all caught up.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((notification) => (
              <li key={notification.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                {notification.link ? (
                  <a href={notification.link} className="min-w-0">
                    <p className="font-semibold text-navy-700 underline">{notification.title}</p>
                    <p className="mt-1 text-sm text-ink-soft">{notification.body}</p>
                  </a>
                ) : (
                  <div>
                    <p className="font-semibold text-ink">{notification.title}</p>
                    <p className="mt-1 text-sm text-ink-soft">{notification.body}</p>
                  </div>
                )}
                <Pill kind={notification.read_at ? "neutral" : "warn"}>
                  {notification.read_at ? "Read" : "Unread"}
                </Pill>
                {!notification.read_at && s.mode === "live" && (
                  <NotificationReadForm id={notification.id} />
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
