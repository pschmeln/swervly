import { Card } from "@/components/ui";
import { ShareArchetype } from "@/features/community/components/share-archetype";
import type { ArchetypeCard as ArchetypeCardModel } from "@/features/profile/archetype";
import { COMMUNITY_ENABLED } from "@/lib/audience";

/**
 * The work-style card (item 18). Plain server markup: same scores, same card.
 * `justFinished` adds the line shown right after the quiz. `share` adds "Share to Community"
 * (item 19); pass whether the student already agreed to the Community rules. Never shown while
 * Community is hidden (COMMUNITY_ENABLED).
 */
export function ArchetypeCard({
  card,
  justFinished = false,
  share,
}: {
  card: ArchetypeCardModel;
  justFinished?: boolean;
  share?: { agreed: boolean };
}) {
  return (
    <Card>
      <p className="text-sm font-semibold uppercase tracking-wide text-ink-3">Your work style</p>
      <h2 className="mt-1 font-serif text-3xl font-normal leading-tight text-ink">{card.name}</h2>
      <p className="mt-2 text-ink-2">{card.description}</p>
      <h3 className="mt-4 text-sm font-semibold text-ink">Your top traits</h3>
      <ul className="mt-2 grid gap-2">
        {card.traits.map((trait) => (
          <li key={trait} className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-ink">
            {trait}
          </li>
        ))}
      </ul>
      {justFinished ? (
        <p className="mt-4 text-sm text-ink-3">From your quiz just now. Retake it any time and this card updates.</p>
      ) : null}
      {share && COMMUNITY_ENABLED ? <ShareArchetype agreed={share.agreed} /> : null}
    </Card>
  );
}
