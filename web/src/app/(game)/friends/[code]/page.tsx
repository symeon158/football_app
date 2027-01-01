import { ArrowLeft, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState, Panel } from "@/components/dashboard/panel";
import { AcceptLink } from "@/components/friends/friend-forms";
import { Avatar } from "@/components/game/avatar";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getFriendInvitation } from "@/lib/data/friends";
import { getViewer } from "@/lib/data/viewer";
import { friendCodeOf } from "@/lib/validation/friends";

export const metadata: Metadata = { title: "Add a friend" };

/** Behind the link that a friend has sent. */
export default function FriendLinkPage({ params }: PageProps<"/friends/[code]">) {
  return (
    <div className="space-y-4">
      <Link href="/friends" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Friends
      </Link>
      <Suspense fallback={<Skeleton className="mx-auto h-64 w-full max-w-md rounded-2xl" />}>
        <Content params={params} />
      </Suspense>
    </div>
  );
}

async function Content({ params }: Pick<PageProps<"/friends/[code]">, "params">) {
  await getViewer();
  const code = friendCodeOf(decodeURIComponent((await params).code)), who = code ? await getFriendInvitation(code) : null;
  const friends = <Link href="/friends" className={buttonVariants()}>Your friends</Link>;
  if (!code || !who) return <EmptyState icon={<UserPlus className="size-5" />} title="This link doesn't work any more" body="Ask your friend for the new one, or add them by their manager name." action={friends} />;
  if (who.mine) return <EmptyState icon={<UserPlus className="size-5" />} title="This is your own link" body="Send it to a friend. When they open it, you are connected." action={friends} />;
  return (
    <Panel title="Add a friend" className="mx-auto max-w-md">
      <div className="mb-5 flex flex-col items-center gap-2 text-center">
        <Avatar avatarKey={who.avatarKey} name={who.name} className="size-20" />
        <h1 className="text-xl font-bold">{who.name}</h1>
        <p className="text-sm text-muted-foreground">@{who.username} · Lv {who.level}</p>
        <p className="text-sm">{who.friends ? "You are friends already." : `${who.name} wants to play with you.`}</p>
      </div>
      {who.friends ? <div className="text-center">{friends}</div> : <AcceptLink code={code} />}
    </Panel>
  );
}
