import { type DistrictMeta, type LandmarkDef } from '../config';

/**
 * Primary arterial road centerlines.
 * The central civic superblock (-46..+46 on X and Z) holds the sunlit
 * Founder's Plaza, Central Park, and the player's starter Artisan Workshop
 * apron, surrounded on all four sides by lively dual-lane traffic boulevards.
 */
export const ROAD_LINES = [-56, 56] as const;
export const OUTER_ROAD_LINES = [-136, 136] as const;
export const GRAND_ROAD_LINES = [-216, 216] as const;
export const ALL_ROAD_LINES = [-216, -136, -56, 56, 136, 216] as const;
export const ROAD_HALF_WIDTH = 6.5; // 13m total asphalt road width
export const SIDEWALK_WIDTH = 3.5; // 3.5m elevated pedestrian walkways
export const BLOCK_EDGE = 46; // where sidewalk ends around central block (56 - 6.5 - 3.5 = 46)

export const DISTRICTS: readonly DistrictMeta[] = [
  {
    id: 'downtown',
    name: 'Downtown Financial District',
    shortLabel: 'Downtown',
    accentHex: '#2F6F9F',
    description: 'Glass curtain-wall towers, corporate plazas, and institutional buyers.',
    minX: -260,
    maxX: 48,
    minZ: -260,
    maxZ: -52,
  },
  {
    id: 'luxury',
    name: 'Luxury Terrace District',
    shortLabel: 'Crestview',
    accentHex: '#C5A25D',
    description: 'Cantilevered concrete and teak villas overlooking the eastern promenade.',
    minX: 48,
    maxX: 260,
    minZ: -260,
    maxZ: -44,
  },
  {
    id: 'industrial',
    name: 'Industrial Manufacturing District',
    shortLabel: 'Industrial',
    accentHex: '#C9742A',
    description: 'Artisan workshops, timber yards, sawtooth factories, and supply depots.',
    minX: -260,
    maxX: -52,
    minZ: -52,
    maxZ: 260,
  },
  {
    id: 'commercial',
    name: 'Commercial Shopping District',
    shortLabel: 'Harbor Arcade',
    accentHex: '#1F7A8C',
    description: 'Glazed retail arcades, cafés, furniture showrooms, and foot traffic.',
    minX: 52,
    maxX: 260,
    minZ: -44,
    maxZ: 48,
  },
  {
    id: 'residential',
    name: 'Residential Neighbourhood',
    shortLabel: 'Alder Street',
    accentHex: '#6F8F5B',
    description: 'Sunlit brick townhouses, green courtyards, and local homeowners.',
    minX: 52,
    maxX: 260,
    minZ: 48,
    maxZ: 260,
  },
  {
    id: 'park',
    name: 'Central Park & Sakura Plaza',
    shortLabel: 'Sakura Plaza',
    accentHex: '#D87A9A',
    description: 'Founder’s Fountain, cherry blossom groves, and the starter workshop courtyard.',
    minX: -52,
    maxX: 52,
    minZ: -52,
    maxZ: 260,
  },
];

export const LANDMARKS: readonly LandmarkDef[] = [
  {
    id: 'artisan_workshop',
    name: 'Master Craftsman Workshop',
    districtId: 'park',
    role: 'Personal Workshop',
    description:
      'Your flagship brick-and-timber studio with sawtooth skylights, roll-up delivery bay, and outdoor joinery bench. Ideal for designing and crafting wooden furniture.',
    x: -24,
    z: 14,
    radius: 7.5,
    accentHex: '#C9742A',
    milestoneNote: 'Workbenches, blueprint analysis, and furniture manufacturing unlock in Milestone 3.',
  },
  {
    id: 'founders_fountain',
    name: "Founder's Fountain Plaza",
    districtId: 'park',
    role: 'Civic Landmark',
    description:
      'The sunlit heart of Mega City connecting the Artisan Workshop, Financial Skyline, Shopping Arcade, and Residential Boulevard.',
    x: 0,
    z: 0,
    radius: 9.0,
    accentHex: '#2F6F9F',
    milestoneNote: 'Pedestrian foot-traffic and local market trends converge here.',
  },
  {
    id: 'meridian_tower',
    name: 'Meridian Exchange Tower',
    districtId: 'downtown',
    role: 'Financial HQ',
    description:
      'A stepped curtain-wall tower housing commercial real estate brokers, corporate procurement offices, and city permits.',
    x: 0,
    z: -74,
    radius: 10.5,
    accentHex: '#2F6F9F',
    milestoneNote: 'Property acquisition and corporate contracts unlock in Milestones 5–6.',
  },
  {
    id: 'harbor_arcade',
    name: 'Harborfront Retail Arcade',
    districtId: 'commercial',
    role: 'Retail Hub',
    description:
      'A lively strip of glazed storefronts—Oak & Loom, Cafe Verde, and Harbor Goods—where citizens browse crafted furniture and decor.',
    x: 72,
    z: 0,
    radius: 9.5,
    accentHex: '#1F7A8C',
    milestoneNote: 'Shopkeeper selling, pricing, and storefront leasing unlock in Milestone 5.',
  },
  {
    id: 'alder_residences',
    name: 'Alder Street Residences',
    districtId: 'residential',
    role: 'Neighbourhood',
    description:
      'Modern brick townhouses with cantilevered balconies and hedge courtyards—future clients for bespoke home furnishings.',
    x: 76,
    z: 76,
    radius: 10.0,
    accentHex: '#6F8F5B',
    milestoneNote: 'Neighborhood delivery orders and NPC households expand in Milestones 4–6.',
  },
  {
    id: 'crestview_villa',
    name: 'Crestview Terrace Villas',
    districtId: 'luxury',
    role: 'Luxury Estate',
    description:
      'Architectural concrete and teak residences with reflective pools representing the pinnacle of Mega City real estate.',
    x: 78,
    z: -78,
    radius: 10.5,
    accentHex: '#C5A25D',
    milestoneNote: 'Rare-material commissions and luxury property ownership arrive in Milestone 6.',
  },
  {
    id: 'timber_depot',
    name: 'Northgate Timber & Steel Depot',
    districtId: 'industrial',
    role: 'Supply Yard',
    description:
      'Industrial supply depot stocked with kiln-dried oak planks, steel frames, and palletized raw materials ready for pickup.',
    x: -76,
    z: 16,
    radius: 9.5,
    accentHex: '#C9742A',
    milestoneNote: 'Raw material gathering and inventory loading unlock in Milestone 4.',
  },
];

/** Default spawn sitting on the open southern plaza promenade looking straight North past the Fountain & Workshop toward Meridian Tower. */
export const CITY_SPAWN = {
  x: 0,
  z: 27,
  yaw: 0, // facing -Z toward fountain (0, 0) & Meridian Tower (0, -74)
};

/** Continuous traffic loop waypoints on the four boulevards (right-hand drive). */
export interface TrafficLoop {
  laneOffset: number;
  points: ReadonlyArray<{ x: number; z: number }>;
  direction: 1 | -1;
}

export const TRAFFIC_LOOPS: readonly TrafficLoop[] = [
  // Counter-clockwise outer lane around central block
  {
    laneOffset: 3.1,
    direction: 1,
    points: [
      { x: -59.1, z: -59.1 },
      { x: -59.1, z: 59.1 },
      { x: 59.1, z: 59.1 },
      { x: 59.1, z: -59.1 },
    ],
  },
  // Clockwise inner lane around central block
  {
    laneOffset: -3.1,
    direction: -1,
    points: [
      { x: -52.9, z: -52.9 },
      { x: 52.9, z: -52.9 },
      { x: 52.9, z: 52.9 },
      { x: -52.9, z: 52.9 },
    ],
  },
  // Counter-clockwise grand outer ring boulevard (±136)
  {
    laneOffset: 3.1,
    direction: 1,
    points: [
      { x: -139.1, z: -139.1 },
      { x: -139.1, z: 139.1 },
      { x: 139.1, z: 139.1 },
      { x: 139.1, z: -139.1 },
    ],
  },
  // Clockwise grand outer ring boulevard (±136)
  {
    laneOffset: -3.1,
    direction: -1,
    points: [
      { x: -132.9, z: -132.9 },
      { x: 132.9, z: -132.9 },
      { x: 132.9, z: 132.9 },
      { x: -132.9, z: 132.9 },
    ],
  },
  // Grand perimeter highway loop (±216)
  {
    laneOffset: 3.1,
    direction: 1,
    points: [
      { x: -219.1, z: -219.1 },
      { x: -219.1, z: 219.1 },
      { x: 219.1, z: 219.1 },
      { x: 219.1, z: -219.1 },
    ],
  },
];

/** Sidewalk pedestrian patrol paths placed cleanly along wide unobstructed promenades & retail walks. */
export const PEDESTRIAN_PATHS: ReadonlyArray<ReadonlyArray<{ x: number; z: number }>> = [
  // South Civic Plaza open stone promenade (clear of trees at z=32 and bollards at z=45.1)
  [
    { x: -30, z: 36.5 },
    { x: 30, z: 36.5 },
    { x: 30, z: 40.5 },
    { x: -30, z: 40.5 },
  ],
  // East Civic sidewalk clear of parked cars (x=40±1) and trees (x=42, z=±32)
  [
    { x: 43.2, z: -26 },
    { x: 43.2, z: 26 },
    { x: 36.8, z: 26 },
    { x: 36.8, z: -26 },
  ],
  // North Civic promenade clear of pergolas/trees (z=-26..-32) and traffic lights (z=-45.4)
  [
    { x: -34, z: -36.5 },
    { x: 34, z: -36.5 },
    { x: 34, z: -40.2 },
    { x: -34, z: -40.2 },
  ],
  // Harbor Arcade open retail sidewalk (between parked cars at x=68 and planters at x=74)
  [
    { x: 71.2, z: -26 },
    { x: 71.2, z: 26 },
  ],
];
