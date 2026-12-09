import { PageShell } from "@/components/ui";
import { CompaniesDirectory } from "@/features/community/components/companies-directory";
import { directionFamilies, loadDirectoryCompanies } from "@/features/community/directory";
import { loadChosenDirection } from "@/features/direction/chosen";
import { ChosenDirectionLine } from "@/features/direction/components/chosen-direction";
import { requireOnboardedUser } from "@/lib/auth";

export const metadata = { title: "Companies" };

/**
 * The company directory on its own page, so it stays reachable while Community (where it was a
 * tab) is hidden. Same component and data as that tab: filtered to the chosen direction by default.
 */
export default async function CompaniesPage() {
  const user = await requireOnboardedUser();
  const [chosen, directory] = await Promise.all([loadChosenDirection(user.id), loadDirectoryCompanies(user)]);
  const families = directionFamilies(chosen);
  const directionTitle = families.length > 0 ? (chosen?.title ?? null) : null;

  return (
    <PageShell title="Companies" description="Organizations that hire co-op students, with links to their official careers pages.">
      <ChosenDirectionLine chosen={chosen} />
      <CompaniesDirectory
        companies={directory.companies}
        companyRoles={directory.companyRoles}
        directionTitle={directionTitle}
        directionFamilies={families}
      />
    </PageShell>
  );
}
