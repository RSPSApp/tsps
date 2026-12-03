// Port of 117HD's AstronomyUtils.java at 828a758e, based on Vladimir Agafonkin's SunCalc.
// See public/images/water/LICENSE-117HD.txt and LICENSE-SunCalc.txt.
export const HD_DAY_MS = 86_400_000;
export const HD_DEGREES = Math.PI / 180;
const obliquity = HD_DEGREES * 23.4397;

export type HdSkyVector = [number, number, number];
type Angles = [altitude: number, azimuth: number];

function equatorial(longitude: number, latitude: number): [number, number] {
    return [
        Math.asin(Math.sin(latitude) * Math.cos(obliquity) +
            Math.cos(latitude) * Math.sin(obliquity) * Math.sin(longitude)),
        Math.atan2(Math.sin(longitude) * Math.cos(obliquity) - Math.tan(latitude) * Math.sin(obliquity),
            Math.cos(longitude)),
    ];
}

function horizontal(days: number, latitude: number, longitude: number, declination: number, ascension: number): Angles {
    const phi = latitude * HD_DEGREES;
    const hour = HD_DEGREES * (280.16 + 360.9856235 * days + longitude) - ascension;
    const altitude = Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hour));
    const h = Math.max(altitude, -HD_DEGREES);
    const refraction = 0.0002967 / Math.tan(h + 0.00312536 / (h + 0.08901179));
    const azimuth = Math.atan2(Math.sin(hour), Math.cos(hour) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi)) + Math.PI;
    return [altitude + refraction, azimuth];
}

export function hdSkyDirection([altitude, azimuth]: Angles): HdSkyVector {
    const radius = Math.cos(altitude);
    return [radius * Math.sin(azimuth), Math.sin(altitude), radius * Math.cos(azimuth)];
}

export function sampleHdCelestialPositions(millis: number, latitude: number, longitude: number) {
    const days = millis / HD_DAY_MS - 0.5 + 2440588 - 2451545;
    const mean = HD_DEGREES * (357.5291 + 0.98560028 * days);
    const center = HD_DEGREES * (1.9148 * Math.sin(mean) + 0.02 * Math.sin(2 * mean) + 0.0003 * Math.sin(3 * mean));
    const [sunDeclination, sunAscension] = equatorial(mean + center + HD_DEGREES * 102.9372 + Math.PI, 0);

    const moonMean = HD_DEGREES * (134.963 + 13.064993 * days);
    const moonLongitude = HD_DEGREES * (218.316 + 13.176396 * days + 6.289 * Math.sin(moonMean));
    const moonLatitude = HD_DEGREES * 5.128 * Math.sin(HD_DEGREES * (93.272 + 13.229350 * days));
    const [moonDeclination, moonAscension] = equatorial(moonLongitude, moonLatitude);
    const elongation = Math.acos(Math.max(-1, Math.min(1, Math.sin(sunDeclination) * Math.sin(moonDeclination) +
        Math.cos(sunDeclination) * Math.cos(moonDeclination) * Math.cos(sunAscension - moonAscension))));
    const moonDistance = 385001 - 20905 * Math.cos(moonMean);
    const incidence = Math.atan2(149598000 * Math.sin(elongation), moonDistance - 149598000 * Math.cos(elongation));
    const phaseAngle = Math.atan2(Math.cos(sunDeclination) * Math.sin(sunAscension - moonAscension),
        Math.sin(sunDeclination) * Math.cos(moonDeclination) -
        Math.cos(sunDeclination) * Math.sin(moonDeclination) * Math.cos(sunAscension - moonAscension));
    return {
        sun: horizontal(days, latitude, longitude, sunDeclination, sunAscension),
        moon: horizontal(days, latitude, longitude, moonDeclination, moonAscension),
        illumination: (1 + Math.cos(incidence)) / 2,
        phase: 0.5 + 0.5 * incidence * (phaseAngle < 0 ? -1 : 1) / Math.PI,
    };
}
