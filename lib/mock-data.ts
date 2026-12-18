import type { Activity } from "@/types";

export const activities: Activity[] = [
  {
    id: "resume-1",
    title: "Resume workspace",
    description: "Upload your latest resume to receive a structured review.",
    dateLabel: "Get started",
    status: "Recommended",
  },
  {
    id: "job-1",
    title: "Analyze a job description",
    description: "Compare a target role with your experience and skills.",
    dateLabel: "Next step",
    status: "Recommended",
  },
  {
    id: "interview-1",
    title: "Practice an interview",
    description: "Build confidence with role-specific practice questions.",
    dateLabel: "Next step",
    status: "Recommended",
  },
];

export const quickActions = [
  { title: "Analyze my resume", description: "Understand strengths and improvement areas.", href: "/dashboard#resume", icon: "file" },
  { title: "Match a job", description: "Compare your resume with a job description.", href: "/dashboard#job-match", icon: "target" },
  { title: "Practice interviews", description: "Prepare for technical and behavioral rounds.", href: "/dashboard#interviews", icon: "messages" },
] as const;
