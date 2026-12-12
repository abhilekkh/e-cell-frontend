"use client";

import { useState } from "react";
import { ChevronDown, Lock, Radio } from "lucide-react";
import {
  defaultProblemStatements,
  type ProblemStatement,
} from "@/data/businessMandateCases";
import PracticeCases from "./PracticeCases";

const sealedSlots = [
  {
    code: "01",
    label: "PARTNER BRIEF // 01",
    note: "Company strategy & unit economics challenge is being finalized for Round 1 release.",
    bars: [65, 92, 48, 76, 84, 38, 72],
  },
  {
    code: "02",
    label: "PARTNER BRIEF // 02",
    note: "Registered teams will receive an update in their dashboard as soon as problem statements go live.",
    bars: [44, 70, 88, 52, 95, 62, 54],
  },
  {
    code: "03",
    label: "PARTNER BRIEF // 03",
    note: "Round 1 deck submission unlocks automatically once the official statements are posted.",
    bars: [82, 46, 68, 90, 54, 78, 60],
  },
] as const;

export default function ProblemStatementsShowcase({
  officialStatements,
  selectedCode,
  onSelectCase,
  practiceByDefault = false,
}: {
  officialStatements: ProblemStatement[];
  selectedCode?: string;
  onSelectCase?: (code: string) => void;
  practiceByDefault?: boolean;
}) {
  const [showPractice, setShowPractice] = useState(practiceByDefault);

  if (officialStatements.length > 0) {
    return (
      <PracticeCases
        cases={officialStatements}
        selectedCode={selectedCode}
        onSelectCase={onSelectCase}
      />
    );
  }

  return (
    <div className="mt-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-black/35 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full rounded-full bg-white/60 motion-safe:animate-ping" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
          </span>
          <p className="text-xs font-semibold uppercase tracking-[.22em] text-white/85">
            Official briefs · Uploading shortly
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[.05] px-3 py-1 text-[11px] font-medium text-white/75">
          <Radio className="h-3 w-3" aria-hidden="true" />
          Sealed until release
        </span>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {sealedSlots.map((slot) => (
          <article
            key={slot.code}
            className="relative overflow-hidden rounded-2xl border border-dashed border-white/20 bg-white/[.025] p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[11px] font-semibold tracking-[.22em] text-white/50">
                {slot.label}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[.05] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/70">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Locked
              </span>
            </div>

            <div
              aria-hidden="true"
              className="mt-5 flex h-16 items-end justify-between gap-2 rounded-xl border border-white/10 bg-black/35 px-4 py-3"
            >
              {slot.bars.map((height, idx) => (
                <span
                  key={idx}
                  className="flex-1 rounded-full bg-white/20"
                  style={{ height: `${height}%` }}
                />
              ))}
            </div>

            <div aria-hidden="true" className="mt-5 space-y-2.5">
              <div className="h-4 w-4/5 rounded bg-white/15" />
              <div className="h-3 w-3/5 rounded bg-white/[.08]" />
            </div>

            <p className="mt-5 text-sm leading-6 text-white/65">{slot.note}</p>

            <p className="mt-5 border-t border-white/10 pt-3 font-mono text-[11px] uppercase tracking-[.16em] text-white/45">
              Status: Uploading shortly
            </p>
          </article>
        ))}
      </div>

      <div className="rounded-2xl border border-white/12 bg-white/[.02] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-white">
              Want to warm up before the official release?
            </p>
            <p className="mt-0.5 text-xs text-white/60">
              Preview sample practice cases to see the format and expected deck
              deliverables.
            </p>
          </div>
          <button
            type="button"
            aria-expanded={showPractice}
            onClick={() => setShowPractice((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-lg border border-white/25 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/10"
          >
            {showPractice ? "Hide sample cases" : "Preview sample practice cases"}
            <ChevronDown
              aria-hidden="true"
              className={`h-4 w-4 transition-transform duration-200 ${showPractice ? "rotate-180" : ""}`}
            />
          </button>
        </div>

        {showPractice && (
          <div className="border-t border-white/10 pt-2">
            <PracticeCases cases={defaultProblemStatements} />
          </div>
        )}
      </div>
    </div>
  );
}
