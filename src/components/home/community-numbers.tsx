import { Section, SectionHeading } from "@/components/common/section";
import { AnimatedCounter, StaggerContainer, StaggerItem } from "@/components/motion";
import { communityNumbers } from "@/lib/services/community";
import { numbersSection } from "@/lib/content/home";

/** Members, events, guests and cities as the database counts them. The homepage and the About page show the same numbers. */
export async function CommunityNumbers({ className = "bg-brand-white" }: { className?: string }) {
  const numbers = await communityNumbers().catch(() => null);
  if (!numbers?.members) return null;
  const list = [
    { label: numbers.members === 1 ? "Active member" : "Active members", value: numbers.members },
    { label: numbers.events === 1 ? "Event held" : "Events held", value: numbers.events },
    { label: "Guests at our events", value: numbers.guests },
    { label: numbers.cities === 1 ? "City" : "Cities", value: numbers.cities },
  ].filter((one) => one.value > 0);
  return (
    <Section className={className}>
      <SectionHeading eyebrow="Our community" title={numbersSection.title} description={numbersSection.description} />
      <StaggerContainer className="mt-12 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {list.map((one) => (
          <StaggerItem key={one.label} className="h-full">
            <div className="flex h-full flex-col items-center justify-center gap-2 rounded-3xl bg-brand-cloud px-4 py-8 text-center ring-1 ring-brand-border sm:py-10">
              <AnimatedCounter value={one.value} className="text-4xl font-extrabold tracking-tight text-brand-ink tabular-nums sm:text-5xl" />
              <span className="text-xs font-semibold text-brand-secondary sm:text-sm">{one.label}</span>
            </div>
          </StaggerItem>
        ))}
      </StaggerContainer>
    </Section>
  );
}
