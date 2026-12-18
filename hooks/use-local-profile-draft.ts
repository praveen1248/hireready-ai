"use client";

import { useSyncExternalStore } from "react";
import { readLocalProfile, subscribeToLocalProfile } from "@/lib/profile-local";

const getServerSnapshot = () => null;

/** Details saved in this browser before accounts existed, or null. */
export function useLocalProfileDraft() {
  return useSyncExternalStore(subscribeToLocalProfile, readLocalProfile, getServerSnapshot);
}
