import { useState, useMemo, useCallback } from "react";
import { useClinicianCaseload } from "@/hooks/useClinicianCaseload";
import { PatientCard } from "@/components/clinician/PatientCard";
import {
  CaseloadFilters,
  filterAndSortCaseload,
  compareReviewOrder,
  type RiskFilter,
  type EngagementFilter,
  type SortPreset,
} from "@/components/clinician/CaseloadFilters";


import { Button } from "@/components/ui/button";
import { RoleHelpButton } from "@/components/RoleHelpButton";
import { DashboardTour } from "@/components/tour/DashboardTour";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Stethoscope, Users, ArrowRight, Activity, X, RefreshCw,
  Brain, ClipboardList
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { practiceDaysAgo } from "@/lib/localDate";

export default function ClinicianPanel() {
  const { patients, isLoading, error, lastUpdatedAt, refetch, isAdmin } = useClinicianCaseload();
  const navigate = useNavigate();

  // Filter/sort state
  const [search, setSearch] = useState("");
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("all");
  const [engagementFilter, setEngagementFilter] = useState<EngagementFilter>("all");
  const [sortPreset, setSortPreset] = useState<SortPreset>("needs_attention");
  const [aphasiaFilter, setAphasiaFilter] = useState("all");
  const [lateralityFilter, setLateralityFilter] = useState("all");
  const [chronicityFilter, setChronicityFilter] = useState("all");

  // Apply base filters first
  const baseFiltered = useMemo(
    () => filterAndSortCaseload(patients, search, riskFilter, engagementFilter, sortPreset),
    [patients, search, riskFilter, engagementFilter, sortPreset]
  );

  // Apply phenotype filters on top
  const filtered = useMemo(() => {
    let result = baseFiltered;
    if (aphasiaFilter !== "all") {
      result = result.filter(p => (p.aphasiaType || "unknown") === aphasiaFilter);
    }
    if (lateralityFilter !== "all") {
      result = result.filter(p => (p.laterality || "unknown") === lateralityFilter);
    }
    if (chronicityFilter !== "all") {
      result = result.filter(p => (p.chronicity || "unknown") === chronicityFilter);
    }
    return result;
  }, [baseFiltered, aphasiaFilter, lateralityFilter, chronicityFilter]);

  // Unique phenotype values for filter dropdowns
  const phenotypeOptions = useMemo(() => {
    const aphasia = new Set<string>();
    const lat = new Set<string>();
    const chron = new Set<string>();
    for (const p of patients) {
      aphasia.add(p.aphasiaType || "unknown");
      lat.add(p.laterality || "unknown");
      chron.add(p.chronicity || "unknown");
    }
    return {
      aphasia: Array.from(aphasia).sort(),
      laterality: Array.from(lat).sort(),
      chronicity: Array.from(chron).sort(),
    };
  }, [patients]);

  // Needs attention patients
  const needsAttention = useMemo(() => {
    return patients.filter(p =>
      (p.reviewEvidence?.length ?? 0) > 0 || p.criticalAlertCount > 0 || p.activeAlertCount > 0 || p.trend === "down" ||
      !p.lastActiveDate || (practiceDaysAgo(p.lastActiveDate) ?? 0) >= 3
    ).sort(compareReviewOrder);
  }, [patients]);

  const activePatients = patients.filter(p => p.adherenceDays7d > 0).length;
  const scoredResponses = patients.reduce((total, p) => total + p.trials7d, 0);
  const withScore = patients.filter(p => p.avgAccuracy7d != null);
  const meanScore = withScore.length ? Math.round(withScore.reduce((sum, p) => sum + p.avgAccuracy7d!, 0) / withScore.length) : null;
  const meanDays = patients.length ? (patients.reduce((sum, p) => sum + p.adherenceDays7d, 0) / patients.length).toFixed(1) : null;
  const hasData = !isLoading && !error;
  const metrics = [
    { label: isAdmin ? "Visible patients" : "Assigned patients", value: patients.length },
    { label: "Patients with recorded practice", value: activePatients },
    { label: "Scored responses", value: scoredResponses },
  ];
  const handlePatientClick = useCallback((profileId: string) => {
    // Open the patient in the review hub by passing their profile id explicitly.
    // Do NOT use switchProfile / switch_active_profile here: that RPC is scoped
    // to auth.uid() and cannot activate a patient owned by a different account,
    // so it would leave the clinician viewing their own (empty) data.
    navigate(`/clinician/review?profile=${encodeURIComponent(profileId)}`);
  }, [navigate]);

  const hasActiveFilters = riskFilter !== "all" || engagementFilter !== "all" || search.trim() ||
    aphasiaFilter !== "all" || lateralityFilter !== "all" || chronicityFilter !== "all";

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-3 py-4 sm:px-6 sm:py-7">
      <DashboardTour role="clinician" ready={hasData} />
      <header data-tour="cl-header" className="overflow-hidden rounded-2xl bg-[#123b43] text-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-5 p-5 sm:p-8">
          <div>
            <div className="mb-3 flex items-center gap-2 text-sm text-teal-100">
              <Stethoscope className="size-4" aria-hidden="true" />
              {new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date())}
            </div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Clinician Dashboard</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="secondary" size="sm"><Link to="/today">Daily session <ArrowRight className="size-4" /></Link></Button>
            <Button asChild variant="ghost" size="sm" className="border border-white/40"><Link to="/clinician/trial"><ClipboardList className="size-4" /> Trial</Link></Button>
            <RoleHelpButton role="clinician" spotlight />
          </div>
        </div>
        <dl data-tour="cl-cohort" className="grid grid-cols-3 border-t border-white/20 bg-black/10">
          {metrics.map(({ label, value }, i) => <div key={label} className="min-w-0 border-r border-white/15 px-3 py-4 last:border-0 sm:px-8">
            <dt className="text-xs leading-tight text-teal-50 sm:text-sm">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl">{hasData ? value.toLocaleString() : "—"}</dd>
            {i > 0 && <span className="text-xs text-teal-100">Past 7 days</span>}
          </div>)}
        </dl>
      </header>

      <div className="grid gap-4 lg:grid-cols-[1.65fr_1fr]">
        <section data-tour="cl-attention" className="overflow-hidden rounded-xl border bg-card">
          <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
            <h2 className="text-xl font-semibold tracking-tight">Review queue</h2>
            {hasData && <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">{needsAttention.length} to review</span>}
          </div>
          {!hasData ? <p className="p-5 text-sm text-muted-foreground">{isLoading ? "Loading review queue…" : "Review queue unavailable."}</p> :
            needsAttention.length === 0 ? <p className="p-5 text-sm text-muted-foreground">{patients.length ? "No patients currently meet the review criteria." : "The queue will populate when patients are assigned."}</p> :
            <ul className="max-h-80 divide-y overflow-y-auto">{needsAttention.map(p => {
              const reasons = [];
              if (p.criticalAlertCount) reasons.push(`${p.criticalAlertCount} critical alert${p.criticalAlertCount === 1 ? "" : "s"}`);
              else if (p.activeAlertCount) reasons.push(`${p.activeAlertCount} active alert${p.activeAlertCount === 1 ? "" : "s"}`);
              if (p.trend === "down") reasons.push(`Practice score ${p.accuracyDelta7d} percentage points vs preceding week (${p.trials7d} vs ${p.priorTrials7d} scored responses)`);
              if (!p.lastActiveDate) reasons.push("No recorded activity date in the past 14 days");
              else if ((practiceDaysAgo(p.lastActiveDate) ?? 0) >= 3) reasons.push(`Last recorded practice ${p.lastActiveDate} · ${practiceDaysAgo(p.lastActiveDate)} days ago`);
              reasons.push(...(p.reviewEvidence ?? []));
              return <li key={p.profileId}><button type="button" onClick={() => navigate(`/clinician/review?profile=${encodeURIComponent(p.profileId)}`, {state: {profileId: p.profileId, reasons, examples: p.cueExamples}})}
                className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset">
                <span aria-hidden="true" className={`h-9 w-1 shrink-0 rounded-full ${p.criticalAlertCount ? "bg-destructive" : "bg-amber-500"}`} />
                <span className="min-w-0 flex-1"><span className="block break-words font-semibold">{p.name}</span><span className="block text-sm text-muted-foreground">{reasons.join(" · ")}</span></span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </button></li>;
            })}</ul>}
        </section>
        <section className="rounded-xl border bg-muted/30 p-5">
          <div className="flex items-center gap-2"><Activity className="size-5 text-primary" /><h2 className="text-xl font-semibold tracking-tight">Practice coverage</h2></div>
          <p className="mt-4 text-sm">{hasData ? `${activePatients} of ${patients.length} patients recorded practice in the past 7 days.` : "Practice coverage is pending."}</p>
          <div aria-hidden="true" className="my-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-teal-600" style={{ width: `${hasData && patients.length ? activePatients / patients.length * 100 : 0}%` }} /></div>
          {hasData && patients.length > 0 && <details><summary className="cursor-pointer py-2 text-sm font-medium">Practice averages</summary><dl className="grid grid-cols-2 gap-3 border-t pt-3 text-sm">
            <div><dt className="text-muted-foreground">Mean active days</dt><dd className="font-semibold">{meanDays} of 7</dd></div>
            <div><dt className="text-muted-foreground">Mean practice score</dt><dd className="font-semibold">{meanScore == null ? "No scores" : `${meanScore}%`}</dd><dd className="text-xs text-muted-foreground">{withScore.length} with scores</dd></div>
          </dl><p className="mt-2 text-xs text-muted-foreground">Each patient with scores contributes equally. Task difficulty and cueing can vary.</p></details>}
          {isAdmin && <Link to="/admin/cohort-research" className="mt-4 block rounded-lg border bg-card p-3 hover:border-primary">
            <span className="flex items-center justify-between font-semibold">Compare patient cohorts <ArrowRight className="size-4" /></span>
            <span className="text-sm text-muted-foreground">Explore practice change by game, stroke mechanism and aphasia type.</span>
          </Link>}
        </section>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-semibold tracking-tight">Patient directory</h2>
        <Button variant="ghost" size="sm" onClick={refetch} disabled={isLoading} aria-label="Refresh caseload"><RefreshCw className="size-4" />{lastUpdatedAt ? `Updated ${lastUpdatedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Refresh"}</Button>
      </div>
      {/* Filters — single surface (removed redundant triage chips) */}
      {!isLoading && patients.length > 0 && (
        <div data-tour="cl-filters" className="space-y-3 rounded-xl border bg-card p-4">
          <CaseloadFilters
            search={search}
            onSearchChange={setSearch}
            riskFilter={riskFilter}
            onRiskFilterChange={setRiskFilter}
            engagementFilter={engagementFilter}
            onEngagementFilterChange={setEngagementFilter}
            sortPreset={sortPreset}
            onSortPresetChange={setSortPreset}
            totalCount={patients.length}
            filteredCount={filtered.length}
          />
          {/* Phenotype filters */}
          {(hasActiveFilters || Object.values(phenotypeOptions).some(options => options.length > 1)) && <div data-tour="cl-phenotype" className="flex flex-wrap items-center gap-2">

            <Brain className="w-4 h-4 text-muted-foreground" />
            <span className="text-xs text-muted-foreground uppercase tracking-wider">Phenotype:</span>
            {phenotypeOptions.aphasia.length > 1 && (
              <Select value={aphasiaFilter} onValueChange={setAphasiaFilter}>
                <SelectTrigger className="w-[130px] h-8 text-xs">
                  <SelectValue placeholder="Aphasia" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All aphasia</SelectItem>
                  {phenotypeOptions.aphasia.map(v => (
                    <SelectItem key={v} value={v}>{v === "unknown" ? "Not classified" : v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {phenotypeOptions.laterality.length > 1 && (
              <Select value={lateralityFilter} onValueChange={setLateralityFilter}>
                <SelectTrigger className="w-[120px] h-8 text-xs">
                  <SelectValue placeholder="Laterality" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All sides</SelectItem>
                  {phenotypeOptions.laterality.map(v => (
                    <SelectItem key={v} value={v}>{v === "unknown" ? "Unknown" : v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {phenotypeOptions.chronicity.length > 1 && (
              <Select value={chronicityFilter} onValueChange={setChronicityFilter}>
                <SelectTrigger className="w-[120px] h-8 text-xs">
                  <SelectValue placeholder="Chronicity" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All phases</SelectItem>
                  {phenotypeOptions.chronicity.map(v => (
                    <SelectItem key={v} value={v}>{v === "unknown" ? "Unknown" : v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setRiskFilter("all");
                  setEngagementFilter("all");
                  setSearch("");
                  setAphasiaFilter("all");
                  setLateralityFilter("all");
                  setChronicityFilter("all");
                }}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors ml-auto sm:ml-0"
              >
                <X className="w-3 h-3" />
                <span>Clear filters</span>
              </button>
            )}
          </div>}
        </div>
      )}

      {/* Content */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-40 rounded-lg bg-muted/50 animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div className="text-center py-12 text-destructive">
          <p className="text-sm">{error}</p>
        </div>
      ) : patients.length === 0 ? (
        <div className="text-center py-16 space-y-3">
          <Users className="w-12 h-12 text-muted-foreground mx-auto" />
          <h2 className="text-lg font-semibold">{isAdmin ? "No patient profiles" : "No assigned patients"}</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            {isAdmin ? "Patient profiles will appear here when available." : "Patient assignments will appear here once linked by an administrator."}
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <p className="text-sm">No patients match the current filters.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((patient) => (
            <PatientCard
              key={patient.profileId}
              patient={patient}
              onClick={handlePatientClick}
            />
          ))}
        </div>
      )}
    </div>
  );
}
