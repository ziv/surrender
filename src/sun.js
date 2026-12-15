// Where the sun is, from the place, the date and the time on the clock there.
// Good to a fraction of a degree, which is far finer than anything else in the model.

const RAD = Math.PI / 180;

/** Azimuth (degrees clockwise from north) and elevation (degrees above the horizon) of the sun. */
export function sunPosition(date, lat, lon) {
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0; // days since 1 January 2000, noon
  const meanLongitude = 280.46 + 0.9856474 * d;
  const anomaly = (357.528 + 0.9856003 * d) * RAD;
  const lambda = (meanLongitude + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = (23.439 - 0.0000004 * d) * RAD;
  const rightAscension = Math.atan2(Math.cos(tilt) * Math.sin(lambda), Math.cos(lambda));
  const declination = Math.asin(Math.sin(tilt) * Math.sin(lambda));
  const siderealHours = 18.697374558 + 24.06570982441908 * d;
  const hourAngle = (siderealHours * 15 + lon) * RAD - rightAscension;
  const phi = lat * RAD;
  const elevation = Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle));
  const azimuth = Math.atan2(-Math.sin(hourAngle), Math.tan(declination) * Math.cos(phi) - Math.sin(phi) * Math.cos(hourAngle));
  return { azimuth: (azimuth / RAD + 360) % 360, elevation: elevation / RAD };
}

/** Minutes that clocks in a time zone are ahead of UTC at a given moment. */
function zoneOffset(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(ms));
  const v = Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
  return (Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute, v.second) - ms) / 60000;
}

/** The moment at which clocks in `timeZone` show `hours` (0..24, fractions allowed) on the day 'YYYY-MM-DD'. */
export function momentAt(day, hours, timeZone) {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d) + hours * 3600000;
  return new Date(guess - zoneOffset(guess, timeZone) * 60000);
}

/** Clock times of sunrise, the sun's highest point and sunset on a day, in hours; null where the sun does not cross the horizon. */
export function sunTimes(day, lat, lon, timeZone) {
  let rise = null;
  let set = null;
  let noon = 12;
  let top = -90;
  let before = sunPosition(momentAt(day, 0, timeZone), lat, lon).elevation;
  for (let h = 1 / 30; h <= 24; h += 1 / 30) {
    const el = sunPosition(momentAt(day, h, timeZone), lat, lon).elevation;
    if (before < -0.83 && el >= -0.83 && rise === null) rise = h;
    if (before >= -0.83 && el < -0.83) set = h;
    if (el > top) [top, noon] = [el, h];
    before = el;
  }
  return { rise, noon, set };
}

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** The compass point nearest to an azimuth. */
export function compassPoint(azimuth) {
  return POINTS[Math.round(azimuth / 45) % 8];
}
