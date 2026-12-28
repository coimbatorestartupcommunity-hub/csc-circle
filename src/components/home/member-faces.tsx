import Image from "next/image";
import Link from "next/link";
import { CtaLink } from "@/components/common/cta-link";
import { Section, SectionHeading } from "@/components/common/section";
import { memberFaces } from "@/lib/services/community";
import { initials } from "@/lib/format";

/** Members who show their photo on the public CSC Profile. */
export async function MemberFaces() {
  const faces = await memberFaces(12).catch(() => []);
  if (faces.length < 4) return null;
  return (
    <Section className="bg-brand-cloud">
      <SectionHeading eyebrow="CSC Profiles" title="Meet the People in the Circle." description="Members say what they are looking for and what they can help with. Open a profile and start a conversation." />
      <ul className="mx-auto mt-12 grid max-w-4xl grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 lg:grid-cols-6">
        {faces.map((face) => (
          <li key={face.memberId} className="min-w-0">
            <Link href={`/members/${face.memberId}`} prefetch={false} className="group flex flex-col items-center gap-2.5 rounded-2xl p-1 text-center focus-visible:ring-3 focus-visible:ring-ring/50">
              <span className="relative flex size-20 items-center justify-center overflow-hidden rounded-full bg-brand-purple text-xl font-bold text-brand-ink ring-2 ring-brand-white shadow-sm transition group-hover:scale-105 sm:size-24">
                <span aria-hidden>{initials(face.name)}</span>
                <Image src={`/api/members/${face.memberId}/portrait`} alt="" fill unoptimized loading="lazy" sizes="96px" className="object-cover" />
              </span>
              <span className="line-clamp-2 w-full text-xs font-semibold [overflow-wrap:anywhere] text-brand-ink sm:text-sm">{face.name}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-10 flex justify-center"><CtaLink href="/members" variant="outline">See All CSC Profiles</CtaLink></div>
    </Section>
  );
}
