export type Activity = {
  id: string;
  title: string;
  description: string;
  dateLabel: string;
  status: "Completed" | "In progress" | "Recommended";
};

export const CAREER_STAGES = [
  "Student",
  "Entry level",
  "1–3 years",
  "3–5 years",
  "5–10 years",
  "10+ years",
  "Career changer",
] as const;

export type CareerStage = (typeof CAREER_STAGES)[number];

export type CandidateProfile = {
  fullName: string;
  targetRole: string;
  /** Empty until the candidate picks a stage. */
  experienceLevel: CareerStage | "";
  country: string;
};
