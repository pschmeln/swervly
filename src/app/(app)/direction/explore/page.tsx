import { redirect } from "next/navigation";
import { ROUTES } from "@/lib/constants";

/** Retired (D12): Companies & opportunities now live at /companies, and the rest repeated Direction. */
export default function CareerExplorePage() {
  redirect(ROUTES.companies);
}
