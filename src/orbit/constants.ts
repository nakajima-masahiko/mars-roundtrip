export const AU_KM = 149_597_870.7;
export const MU_SUN = 1.327_124_400_18e11; // km^3/s^2
export const DAY_S = 86_400;
export const LIGHT_KM_S = 299_792.458;
export const J2000_JD = 2_451_545.0;

export const EARTH = { mu: 398_600.4418, radius: 6378.137, meanRadius: 6371 } as const;
export const MARS = { mu: 42_828.375, radius: 3396.19, meanRadius: 3389.5 } as const;
export const MOON = { radius: 1737.4, distance: 384_400 } as const;
