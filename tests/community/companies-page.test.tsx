import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DirectoryCompany } from "@/features/community/directory-filter";

// /companies (P2): the company directory's own page while Community is hidden. It must never link into Community.

vi.mock("@/db", () => ({ db: {} }));

const { USER, loadDirectoryCompanies } = vi.hoisted(() => {
  const companyId = "00000000-0000-4000-8000-0000000000e1";
  return {
    USER: { id: "00000000-0000-4000-8000-000000000001" },
    loadDirectoryCompanies: vi.fn(async (): Promise<{ companies: DirectoryCompany[]; companyRoles: string[] }> => ({
      companies: [
        {
          id: "acme",
          name: "Acme Robotics",
          field: "Robotics",
          roleCategories: ["mechanical"],
          whyShown: "Hires mechanical co-ops.",
          careersUrl: "https://careers.acme.example/",
          linkCheckedOn: "2026-12-01",
          reviewsHref: `/companies/${companyId}`,
          averages: null,
          viewerHasMajor: true,
          families: [],
        },
      ],
      companyRoles: ["mechanical"],
    })),
  };
});

vi.mock("@/lib/auth", () => ({ requireOnboardedUser: async () => USER }));

vi.mock("@/features/direction/chosen", () => ({
  loadChosenDirection: async () => ({
    nodeId: "occ:onet:17-2141.00",
    title: "Mechanical Engineers",
    level: "occupation",
    href: "/direction/atlas?at=occ%3Aonet%3A17-2141.00",
  }),
}));

vi.mock("@/features/community/directory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/community/directory")>()),
  loadDirectoryCompanies,
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push() {}, refresh() {} }),
}));

import CompaniesPage from "@/app/(app)/companies/page";
import { directionFamilies } from "@/features/community/directory";
import { loadChosenDirection } from "@/features/direction/chosen";

describe("the /companies page", () => {
  it("lists the directory for the signed-in student and has no link into Community", async () => {
    // The page starts filtered to the chosen direction, so list the company under that direction's families.
    const families = directionFamilies(await loadChosenDirection(USER.id));
    expect(families.length).toBeGreaterThan(0);
    const listed = await loadDirectoryCompanies();
    loadDirectoryCompanies.mockClear();
    loadDirectoryCompanies.mockResolvedValueOnce({ ...listed, companies: listed.companies.map((company) => ({ ...company, families })) });

    const html = renderToStaticMarkup(await CompaniesPage());
    expect(loadDirectoryCompanies).toHaveBeenCalledWith(USER);
    expect(html).toContain("Companies &amp; opportunities");
    expect(html).toContain("Acme Robotics");
    expect(html).toContain("Mechanical Engineers");
    expect(html).not.toMatch(/href="\/community/);
    expect(html).not.toMatch(/href="https?:\/\/[^"]*\/community/);
  });
});
