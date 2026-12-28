/**
 * Specs each PC-part category must carry before a product can be published,
 * so the quote builder's compatibility checks always have what they need.
 */
import type { AttributeType } from '../db/types';
import { CHIPSET_NAMES } from './chipsets';
import { GENERATION_NAMES, SOCKET_NAMES } from './cpu-platforms';

type AttrSpec = {
  key: string;
  label: string;
  type: AttributeType;
  unit?: string;
  options?: string[];
  compatKey?: boolean;
  /** Required before a product in this category can be published. */
  required?: boolean;
  filterable?: boolean;
};

const MEMORY_TYPES = ['DDR3', 'DDR4', 'DDR5'];
const FORM_FACTORS = ['E-ATX', 'ATX', 'mATX', 'Mini-ITX'];

export const CANONICAL_ATTRIBUTES: Record<string, AttrSpec[]> = {
  processor: [
    { key: 'generation', label: 'Generation', type: 'enum', options: GENERATION_NAMES },
    { key: 'socket', label: 'Socket', type: 'enum', options: SOCKET_NAMES, compatKey: true, required: true, filterable: true },
    { key: 'memorySupport', label: 'Supported memory', type: 'multi', options: MEMORY_TYPES, required: true, filterable: true },
    { key: 'integratedGraphics', label: 'Integrated graphics', type: 'boolean', required: true, filterable: true },
    { key: 'coolerIncluded', label: 'Cooler in box', type: 'boolean' },
    { key: 'cores', label: 'Cores', type: 'number' },
    { key: 'threads', label: 'Threads', type: 'number' },
    { key: 'boostClockGhz', label: 'Boost clock', type: 'number', unit: 'GHz' },
    { key: 'tdpW', label: 'TDP', type: 'number', unit: 'W' },
  ],
  motherboard: [
    { key: 'socket', label: 'Socket', type: 'enum', options: SOCKET_NAMES, compatKey: true, required: true, filterable: true },
    { key: 'memoryType', label: 'Memory type', type: 'enum', options: MEMORY_TYPES, compatKey: true, required: true, filterable: true },
    { key: 'boardFormFactor', label: 'Form factor', type: 'enum', options: FORM_FACTORS, required: true, filterable: true },
    { key: 'chipset', label: 'Chipset', type: 'enum', options: CHIPSET_NAMES },
    { key: 'memorySlots', label: 'Memory slots', type: 'number' },
    { key: 'm2Slots', label: 'M.2 slots', type: 'number' },
    { key: 'wifi', label: 'Wi-Fi', type: 'boolean', filterable: true },
  ],
  'ram-desktop': [
    { key: 'memoryType', label: 'Memory type', type: 'enum', options: MEMORY_TYPES, compatKey: true, required: true, filterable: true },
    { key: 'capacityGb', label: 'Total capacity', type: 'number', unit: 'GB', required: true, filterable: true },
    { key: 'modules', label: 'Modules in kit', type: 'number' },
    { key: 'speedMhz', label: 'Speed', type: 'number', unit: 'MHz', filterable: true },
    { key: 'casLatency', label: 'CAS latency', type: 'number' },
  ],
  'ram-laptop': [
    { key: 'memoryType', label: 'Memory type', type: 'enum', options: MEMORY_TYPES, compatKey: true, required: true, filterable: true },
    { key: 'capacityGb', label: 'Capacity', type: 'number', unit: 'GB', required: true, filterable: true },
    { key: 'speedMhz', label: 'Speed', type: 'number', unit: 'MHz' },
  ],
  'ssd-nvme': [
    { key: 'capacityGb', label: 'Capacity', type: 'number', unit: 'GB', required: true, filterable: true },
    { key: 'interface', label: 'Interface', type: 'text', filterable: true },
    { key: 'formFactor', label: 'Form factor', type: 'text' },
  ],
  'ssd-sata': [
    { key: 'capacityGb', label: 'Capacity', type: 'number', unit: 'GB', required: true, filterable: true },
    { key: 'interface', label: 'Interface', type: 'text' },
  ],
  'hdd-internal': [
    { key: 'capacityGb', label: 'Capacity', type: 'number', unit: 'GB', required: true, filterable: true },
    { key: 'rpm', label: 'RPM', type: 'number' },
    { key: 'formFactor', label: 'Form factor', type: 'text' },
  ],
  'graphics-card': [
    { key: 'gpuChipset', label: 'GPU', type: 'text', required: true, filterable: true },
    { key: 'vramGb', label: 'VRAM', type: 'number', unit: 'GB', required: true, filterable: true },
    { key: 'recommendedPsuW', label: 'Recommended PSU', type: 'number', unit: 'W', required: true },
    { key: 'lengthMm', label: 'Card length', type: 'number', unit: 'mm' },
  ],
  'power-supply': [
    { key: 'wattage', label: 'Wattage', type: 'number', unit: 'W', required: true, filterable: true },
    { key: 'efficiency', label: 'Efficiency', type: 'text', filterable: true },
    { key: 'modular', label: 'Modular', type: 'text' },
  ],
  cabinet: [
    { key: 'caseSupportedFormFactors', label: 'Supported boards', type: 'multi', options: FORM_FACTORS, required: true, filterable: true },
    { key: 'psuIncluded', label: 'PSU included', type: 'boolean', required: true },
    { key: 'maxGpuLengthMm', label: 'Max GPU length', type: 'number', unit: 'mm' },
  ],
  'cpu-cooler': [
    { key: 'supportedSockets', label: 'Supported sockets', type: 'multi', options: SOCKET_NAMES, required: true, filterable: true },
    { key: 'coolerType', label: 'Cooler type', type: 'text' },
    { key: 'tdpRatingW', label: 'TDP rating', type: 'number', unit: 'W' },
  ],
  monitor: [
    { key: 'screenSizeIn', label: 'Screen size', type: 'number', unit: 'in', filterable: true },
    { key: 'resolution', label: 'Resolution', type: 'text', filterable: true },
    { key: 'refreshRateHz', label: 'Refresh rate', type: 'number', unit: 'Hz', filterable: true },
    { key: 'panelType', label: 'Panel', type: 'text' },
  ],
  'laptop-charger': [
    { key: 'wattage', label: 'Wattage', type: 'number', unit: 'W', filterable: true },
    { key: 'connectorType', label: 'Connector', type: 'text', filterable: true },
  ],
  'laptop-screen': [
    { key: 'screenSizeIn', label: 'Screen size', type: 'number', unit: 'in', filterable: true },
    { key: 'screenPin', label: 'Pin', type: 'text', filterable: true },
    { key: 'resolution', label: 'Resolution', type: 'text' },
  ],
};

function requiredSpecKeys(categoryId: string): string[] {
  return (CANONICAL_ATTRIBUTES[categoryId] ?? []).filter((a) => a.required).map((a) => a.key);
}

/** Required spec keys that are missing on a product (empty = complete). */
export function missingRequiredSpecs(categoryId: string, specs: Record<string, unknown>): string[] {
  return requiredSpecKeys(categoryId).filter((key) => {
    const value = specs[key];
    return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
  });
}
