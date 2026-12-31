import type { Metadata } from "next";
import { Suspense } from "react";

import { ProfileEditor } from "@/components/progression/profile-editor";
import { ProfileView } from "@/components/progression/profile-view";
import { Skeleton } from "@/components/ui/skeleton";
import { getCareer } from "@/lib/data/career";
import { getManagerProfile } from "@/lib/data/progression";
import { getViewer } from "@/lib/data/viewer";

export const metadata: Metadata = { title: "Profile" };

export default function ProfilePage() {
  return (
    <Suspense fallback={<Skeleton className="h-[32rem] rounded-3xl" />}>
      <ProfileContent />
    </Suspense>
  );
}

async function ProfileContent() {
  const viewer = await getViewer();
  const [profile, career] = await Promise.all([getManagerProfile(viewer.username), getCareer(viewer.username)]);
  if (!profile) throw new Error("Your profile could not be loaded.");
  return <ProfileView p={profile} career={career} editor={<ProfileEditor displayName={profile.display_name ?? profile.username} avatarKey={profile.avatar_key} />} />;
}
