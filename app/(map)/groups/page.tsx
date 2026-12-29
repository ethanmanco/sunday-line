import type { Metadata } from "next";
import GroupsPage from "@/components/GroupsPage";

export const metadata: Metadata = {
  title: "Car and motorcycle groups",
  description: "Find or start a car or motorcycle group: share roads and spots on one map, and plan Sunday drives, rides, meets, and track days together.",
  alternates: { canonical: "/groups" },
};

export default function Groups() {
  return <GroupsPage />;
}
