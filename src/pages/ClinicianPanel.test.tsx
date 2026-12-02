import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import ClinicianPanel from "./ClinicianPanel";
import { useClinicianCaseload, type CaseloadPatient } from "@/hooks/useClinicianCaseload";

vi.mock("@/hooks/useClinicianCaseload");
vi.mock("@/components/tour/DashboardTour", () => ({ DashboardTour: () => null }));
vi.mock("@/components/RoleHelpButton", () => ({ RoleHelpButton: () => null }));
afterEach(cleanup);

function open(patients: CaseloadPatient[], isAdmin = false) {
  vi.mocked(useClinicianCaseload).mockReturnValue({ patients, isAdmin, error: null,
    isLoading: false, lastUpdatedAt: null, refetch: vi.fn() });
  render(<MemoryRouter><ClinicianPanel /></MemoryRouter>);
}

it("keeps research reachable for an admin with an empty caseload", () => {
  open([], true);
  expect(screen.getByRole("link", { name: /Compare patient cohorts/ })).toHaveAttribute("href", "/admin/cohort-research");
  expect(screen.getByText("No patient profiles")).toBeVisible();
});

it("shows every qualifying patient, explains missing activity and scopes research access", () => {
  open(Array.from({ length: 6 }, (_, i) => ({
    profileId: String(i), userId: String(i), name: "Case " + i, strokeDate: null, daysPostStroke: null,
    aphasiaLabel: null, aphasiaType: null, laterality: null, chronicity: null, strokeMechanism: null,
    trials7d: 0, priorTrials7d: 0, adherenceDays7d: 0, avgAccuracy7d: null, accuracyDelta7d: null,
    activeAlertCount: 0, criticalAlertCount: 0, lastActiveDate: null, trend: "unknown",
  })));
  expect(screen.getByText("6 to review")).toBeVisible();
  expect(within(screen.getByRole("list")).getAllByRole("button", { name: /No recorded activity date/ })).toHaveLength(6);
  expect(screen.queryByRole("link", { name: /Compare patient cohorts/ })).toBeNull();
});

it("keeps an open alert visible when practice scores rise", () => {
  open([{ profileId: "case-a", userId: "a", name: "Case A", strokeDate: null, daysPostStroke: null,
    aphasiaLabel: null, aphasiaType: null, laterality: null, chronicity: null, strokeMechanism: null,
    trials7d: 15, priorTrials7d: 15, adherenceDays7d: 3, avgAccuracy7d: 80, accuracyDelta7d: 10,
    activeAlertCount: 1, criticalAlertCount: 0, lastActiveDate: new Date().toISOString().slice(0,10), trend: "up" }]);
  expect(within(screen.getByRole("list")).getByRole("button", { name: /Case A.*1 active alert/ })).toBeVisible();
});
