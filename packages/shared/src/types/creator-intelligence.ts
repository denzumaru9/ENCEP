/** Creator-owned profile, goals, constraints and memory contracts for Phase 4. */

export type CreatorGoalPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type CreatorGoalStatus = 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
export type CreatorContextProvenance = 'EXPLICIT' | 'INFERRED';
export type CreatorCostPosture = 'FREE_FIRST' | 'LOW_COST' | 'FLEXIBLE';
export type CreatorAutonomyPreference = 'CREATOR_APPROVAL' | 'BOUNDED_AUTONOMY';

export interface CreatorProfileRecord {
  id: string;
  creatorId: string;
  vision: string | null;
  mission: string | null;
  operatingPrinciples: unknown;
  preferredLanguage: string;
  timezone: string;
  costPosture: CreatorCostPosture;
  autonomyPreference: CreatorAutonomyPreference;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorGoalRecord {
  id: string;
  title: string;
  description: string | null;
  desiredOutcome: string | null;
  category: string;
  priority: CreatorGoalPriority;
  status: CreatorGoalStatus;
  targetDate: string | null;
  successCriteria: unknown;
  progressNote: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorConstraintRecord {
  id: string;
  category: string;
  value: unknown;
  provenance: CreatorContextProvenance;
  confidence: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorPreferenceRecord {
  id: string;
  key: string;
  value: unknown;
  provenance: CreatorContextProvenance;
  confidence: number;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorMemoryRecord {
  id: string;
  category: string;
  content: string;
  provenance: CreatorContextProvenance;
  confidence: number;
  pinned: boolean;
  expiresAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorGoalContextSnapshot {
  version: 1;
  creatorId: string;
  generatedAt: string;
  profile: Omit<CreatorProfileRecord, 'id' | 'creatorId' | 'createdAt' | 'updatedAt'> | null;
  activeGoals: CreatorGoalRecord[];
  activeConstraints: CreatorConstraintRecord[];
  selectedPreferences: CreatorPreferenceRecord[];
  selectedMemories: CreatorMemoryRecord[];
  precedence: 'EXPLICIT_CREATOR_INSTRUCTIONS_OVERRIDE_INFERRED_CONTEXT';
  clarificationRequired: boolean;
  warnings: string[];
  limitations: string[];
}
