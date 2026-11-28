import { redirect } from "next/navigation";

export default function MemberSecurityPage() {
  redirect("/profile/settings#security");
}
