import { getDoc, listDocs } from '../db/store';
import { isSupabaseConfigured } from '../supabase/admin';
import type { BuildConfig, BuildProfile } from '../db/types';

export const DEFAULT_BUILD_CONFIG: BuildConfig = {
  platforms: {
    intel: {
      minPaise: 4000000,
      maxPaise: 30000000,
      stepPaise: 500000,
      presetsPaise: [5000000, 10000000, 15000000, 20000000],
    },
    ryzen: {
      minPaise: 4000000,
      maxPaise: 30000000,
      stepPaise: 500000,
      presetsPaise: [5000000, 10000000, 15000000, 20000000],
    },
  },
  tolerancePct: 15,
  stretchPct: 10,
  maxBuildsShown: 3,
  supportedSockets: {
    intel: ['LGA1200', 'LGA1700', 'LGA1851'],
    ryzen: ['AM4', 'AM5'],
  },
  autoServiceItemIds: ['srv-assembly'],
  requireGpuWhenNoIgpu: true,
};

export const DEFAULT_BUILD_PROFILES: BuildProfile[] = [
  {
    id: 'essential',
    name: 'Essential',
    tier: 1,
    isActive: true,
    minBudgetPaise: 4000000,
    maxBudgetPaise: 6000000,
    // Office / home PCs: integrated graphics where the CPU has it.
    shares: { processor: 0.24, motherboard: 0.16, 'ram-desktop': 0.1, 'ssd-nvme': 0.12, 'power-supply': 0.08, cabinet: 0.07, 'graphics-card': 0.15 },
    required: ['processor', 'motherboard', 'ram-desktop', 'ssd-nvme', 'power-supply', 'cabinet'],
    optional: ['graphics-card', 'cpu-cooler'],
    minSpecs: { 'ram-desktop': { capacityGb: 8 }, 'ssd-nvme': { capacityGb: 240 } },
  },
  {
    id: 'balanced',
    name: 'Balanced',
    tier: 2,
    isActive: true,
    minBudgetPaise: 6000001,
    maxBudgetPaise: 12000000,
    // Entry gaming / creator PCs: a dedicated graphics card is always included.
    shares: { processor: 0.2, motherboard: 0.13, 'ram-desktop': 0.09, 'ssd-nvme': 0.1, 'power-supply': 0.07, cabinet: 0.06, 'graphics-card': 0.3 },
    required: ['processor', 'motherboard', 'ram-desktop', 'graphics-card', 'ssd-nvme', 'power-supply', 'cabinet'],
    optional: ['cpu-cooler'],
    minSpecs: { 'ram-desktop': { capacityGb: 16 }, 'ssd-nvme': { capacityGb: 500 } },
  },
  {
    id: 'performance',
    name: 'Performance',
    tier: 3,
    isActive: true,
    minBudgetPaise: 12000001,
    maxBudgetPaise: 30000000,
    shares: { processor: 0.16, motherboard: 0.11, 'ram-desktop': 0.08, 'ssd-nvme': 0.08, 'power-supply': 0.07, cabinet: 0.05, 'graphics-card': 0.4 },
    required: ['processor', 'motherboard', 'ram-desktop', 'graphics-card', 'ssd-nvme', 'power-supply', 'cabinet'],
    optional: ['cpu-cooler'],
    minSpecs: { 'ram-desktop': { capacityGb: 16 }, 'ssd-nvme': { capacityGb: 1000 } },
  },
];

export async function getBuildConfig(): Promise<BuildConfig> {
  if (!isSupabaseConfigured()) return DEFAULT_BUILD_CONFIG;
  const stored = await getDoc<Partial<BuildConfig>>('settings', 'buildConfig');
  if (!stored) return DEFAULT_BUILD_CONFIG;
  const { id: _id, ...config } = stored as Partial<BuildConfig> & { id?: string };
  return { ...DEFAULT_BUILD_CONFIG, ...config };
}

export async function getBuildProfiles(): Promise<BuildProfile[]> {
  if (!isSupabaseConfigured()) return DEFAULT_BUILD_PROFILES;
  const profiles = await listDocs<BuildProfile>('build_profiles', { eq: { is_active: true } });
  return profiles.length > 0 ? profiles : DEFAULT_BUILD_PROFILES;
}
