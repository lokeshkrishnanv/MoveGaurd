/** Labels for the profile fields the routine planner uses, shared by Settings and onboarding (no JSX). */
import type { ActivityContext, ExperienceLevel } from '@moveguard/core';

export const ACTIVITY_LABELS: Readonly<Record<ActivityContext, string>> = {
  running: 'Running',
  team_sport: 'Team sport',
  court_sport: 'Court sport',
  gym: 'Gym training',
  dance: 'Dance',
  general_fitness: 'General fitness',
  returning_to_activity: 'Returning to activity',
};

export const EXPERIENCE_OPTIONS: { value: ExperienceLevel; label: string; description: string }[] = [
  { value: 'new', label: 'New to training', description: 'Your routine starts with the gentlest versions of each exercise.' },
  { value: 'regular', label: 'Train regularly', description: 'Routines can include harder versions of each exercise.' },
  { value: 'competitive', label: 'Competitive', description: 'You compete in a sport. Routines can include harder versions of each exercise.' },
];
