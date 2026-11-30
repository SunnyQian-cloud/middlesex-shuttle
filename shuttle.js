/* Middlesex Shuttle — shared logic used by index.html, driver.html and the tests.
 *
 * How the estimate works (plain English):
 *  - The shuttle drives a fixed loop: Campus → Stop 1 → Stop 2 → Campus.
 *  - The driver's phone works out which leg of the loop it is on, by noticing when it
 *    reaches each stop in order, and sends that along with its GPS position.
 *  - Students' phones estimate how much of the current leg is left (from how close the
 *    shuttle is to the next stop), turn that into road distance using each leg's length,
 *    then divide by an average speed. Later stops add the following legs plus a short
 *    wait at each town stop.
 *  - How long the shuttle waits at campus between loops is unknown, so anything that
 *    depends on it is shown as "after it leaves campus" or as a minimum ("14+ min").
 *  - Traffic is not considered. These are rough estimates.
 */
(function (root) {
  "use strict";

  const CAMPUS = 0;            // campus is always the first stop
  const DEPART_MARGIN_M = 30;  // must be this far beyond a stop's radius to count as having left
  const OFF_ROUTE_DETOUR_M = 3000;

  /* ---------- geometry ---------- */

  function distance(a, b) {
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  const nextIndex = (i, n) => (i + 1) % n;

  // How far out of the way `pos` is from the straight line of leg `leg` (0 = right on it).
  function detour(cfg, leg, pos) {
    const a = cfg.stops[leg];
    const b = cfg.stops[nextIndex(leg, cfg.stops.length)];
    return distance(a, pos) + distance(pos, b) - distance(a, b);
  }

  /* ---------- driver phone: where in the loop is the shuttle? ----------
   * state = { leg, at }
   *   leg = i means driving from stops[i] toward stops[i + 1]
   *   at  = index of the stop the shuttle is at right now, or null
   */

  function initialState(cfg, pos) {
    const stops = cfg.stops;
    for (let j = 0; j < stops.length; j++) {
      if (distance(pos, stops[j]) <= stops[j].radius) return { leg: j, at: j };
    }
    // Between stops: pick the leg the position fits best; near-ties go to the earlier leg.
    let best = 0;
    let bestDetour = detour(cfg, 0, pos);
    for (let i = 1; i < stops.length; i++) {
      const d = detour(cfg, i, pos);
      if (d < bestDetour - 200) { best = i; bestDetour = d; }
    }
    return { leg: best, at: null };
  }

  function updateState(cfg, state, pos) {
    const stops = cfg.stops;
    if (!state) return initialState(cfg, pos);

    if (state.at !== null) {
      const here = stops[state.at];
      if (distance(pos, here) > here.radius + DEPART_MARGIN_M) return { leg: state.at, at: null };
      return state;
    }
    // Only the next stop in order counts as an arrival, so passing close to another stop
    // on the way somewhere else does not confuse it.
    const next = nextIndex(state.leg, stops.length);
    if (distance(pos, stops[next]) <= stops[next].radius) return { leg: next, at: next };
    // If a stop was skipped, getting back to campus restarts the loop.
    if (next !== CAMPUS && distance(pos, stops[CAMPUS]) <= stops[CAMPUS].radius) {
      return { leg: CAMPUS, at: CAMPUS };
    }
    return state;
  }

  /* ---------- service hours ---------- */

  const toMinutes = (hhmm) => {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  };

  function localMinutes(cfg, date) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: cfg.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(date);
    const get = (t) => Number(parts.find((p) => p.type === t).value);
    return get("hour") * 60 + get("minute");
  }

  function inService(cfg, date) {
    if (cfg.alwaysInService) return true;
    const m = localMinutes(cfg, date);
    return m >= toMinutes(cfg.serviceStart) && m < toMinutes(cfg.serviceEnd);
  }

  function clock(hhmm) {
    const mins = toMinutes(hhmm);
    const h = Math.floor(mins / 60), m = mins % 60;
    return { text: `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}`, pm: h >= 12 };
  }

  function hoursLabel(cfg) {
    const a = clock(cfg.serviceStart), b = clock(cfg.serviceEnd);
    const sfx = (pm) => (pm ? "PM" : "AM");
    return a.pm === b.pm
      ? `${a.text}–${b.text} ${sfx(b.pm)}`
      : `${a.text} ${sfx(a.pm)}–${b.text} ${sfx(b.pm)}`;
  }

  /* ---------- student phone: tracking status and estimates ---------- */

  const timeOf = (v) => (typeof v === "number" ? v : Date.parse(v));

  function trackingStatus(cfg, row, now) {
    if (!row || !row.sharing || row.lat == null || row.lng == null) {
      return { state: inService(cfg, new Date(now)) ? "offline" : "not_running" };
    }
    const age = Math.max(0, (now - timeOf(row.updated_at)) / 1000);
    if (age > cfg.unavailableAfterSeconds) return { state: "unavailable", age };
    if (age > cfg.staleAfterSeconds) return { state: "stale", age };
    return { state: "live", age };
  }

  const legSeconds = (cfg, i) => cfg.legMeters[i] / cfg.avgSpeedMps;

  // Fill in arrival estimates for the stops after `from`, once around the loop.
  // atFrom = true when the shuttle is sitting at `from` right now.
  function walk(cfg, out, from, t, m, atFrom) {
    const n = cfg.stops.length;
    let kind = from === CAMPUS ? (atFrom ? "after_departure" : "after_campus") : "eta";
    if (!atFrom && from !== CAMPUS) t += cfg.dwellSeconds;
    let i = from;
    for (let step = 1; step < n; step++) {
      t += legSeconds(cfg, i);
      m += cfg.legMeters[i];
      i = nextIndex(i, n);
      out[i] = { kind, seconds: t, meters: m };
      if (i === CAMPUS) kind = "after_campus"; // the wait at campus is unknown
      else t += cfg.dwellSeconds;
    }
  }

  // Estimates from the shuttle's reported position, ignoring how old the report is.
  function rawEstimates(cfg, row) {
    const stops = cfg.stops;
    const n = stops.length;
    const out = new Array(n);
    const at = row.at_stop;

    if (at !== null && at !== undefined) {
      out[at] = { kind: at === CAMPUS ? "at_campus" : "at_stop", seconds: 0, meters: 0 };
      walk(cfg, out, at, 0, 0, true);
      return out;
    }

    const leg = row.leg;
    const pos = { lat: row.lat, lng: row.lng };
    if (detour(cfg, leg, pos) > OFF_ROUTE_DETOUR_M) {
      return stops.map(() => ({ kind: "unavailable", reason: "off_route" }));
    }
    const next = nextIndex(leg, n);
    const straight = distance(stops[leg], stops[next]);
    const fractionLeft = straight > 0 ? Math.min(1, Math.max(0, distance(pos, stops[next]) / straight)) : 0;
    const m = fractionLeft * cfg.legMeters[leg];
    const t = m / cfg.avgSpeedMps;
    out[next] = { kind: "eta", seconds: t, meters: m };
    walk(cfg, out, next, t, m, false);
    return out;
  }

  // The main function the student page calls.
  // Returns { status, stops: [ { kind, seconds?, meters?, reason? } per stop ] }
  // kinds: eta | arriving | at_stop | at_campus | after_departure | after_campus | unavailable
  function estimates(cfg, row, now) {
    const status = trackingStatus(cfg, row, now);
    const n = cfg.stops.length;
    if (status.state !== "live" && status.state !== "stale") {
      return { status, stops: Array.from({ length: n }, () => ({ kind: "unavailable" })) };
    }
    const live = status.state === "live";
    const stops = rawEstimates(cfg, row).map((e) => {
      if (e.kind === "unavailable") return e;
      // Things that can change any second ("at the stop", "at campus") are only shown when live.
      if (e.kind === "at_stop" || e.kind === "at_campus" || e.kind === "after_departure") {
        return live ? e : { kind: "unavailable" };
      }
      // eta / after_campus: count down by however old the report is.
      const seconds = e.seconds - status.age;
      const meters = Math.max(0, e.meters - status.age * cfg.avgSpeedMps);
      if (e.kind === "eta" && seconds < 60) {
        return live ? { kind: "arriving", seconds: 0, meters: 0 } : { kind: "unavailable" };
      }
      return { kind: e.kind, seconds: Math.max(seconds, 60), meters };
    });
    return { status, stops };
  }

  // Where the shuttle is around the loop, for the line diagram.
  // Returns { leg, fraction } (fraction = how much of that leg is done, 0–1), or null.
  function loopPosition(cfg, row) {
    if (!row || row.lat == null || row.lng == null) return null;
    if (row.at_stop !== null && row.at_stop !== undefined) return { leg: row.at_stop, fraction: 0 };
    const next = nextIndex(row.leg, cfg.stops.length);
    const straight = distance(cfg.stops[row.leg], cfg.stops[next]);
    const left = straight > 0 ? Math.min(1, Math.max(0, distance(row, cfg.stops[next]) / straight)) : 0;
    return { leg: row.leg, fraction: 1 - left };
  }

  /* ---------- wording ---------- */

  const minutes = (s) => Math.max(1, Math.ceil(s / 60));

  function miles(m) {
    const mi = m / 1609.344;
    return mi < 0.1 ? "under 0.1 mi" : `${mi.toFixed(1)} mi`;
  }

  function ago(sec) {
    if (sec < 60) return `${Math.max(1, Math.round(sec))}s ago`;
    return `${Math.floor(sec / 60)} min ago`;
  }

  function clockTime(cfg, ms) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: cfg.timeZone, hour: "numeric", minute: "2-digit",
    }).format(new Date(ms));
  }

  function statusText(cfg, status, row) {
    switch (status.state) {
      case "live": return `Live · updated ${ago(status.age)}`;
      case "stale": return `Last update ${ago(status.age)} · estimate may be off`;
      case "unavailable": return `Location unavailable · last seen ${clockTime(cfg, timeOf(row.updated_at))}`;
      case "offline": return "Shuttle offline · location isn't being shared";
      default: return `Not running now · daily ${hoursLabel(cfg)}`;
    }
  }

  // Big headline for the selected stop.
  function headline(cfg, result, idx) {
    const e = result.stops[idx];
    if (result.status.state === "not_running") {
      return { big: "—", unit: "", line: "The shuttle isn't running now", sub: `It runs daily ${hoursLabel(cfg)}` };
    }
    switch (e.kind) {
      case "eta": {
        const n = minutes(e.seconds);
        return { big: String(n), unit: "min", line: `Shuttle arriving in about ${n} min`, sub: `${miles(e.meters)} away by road` };
      }
      case "arriving":
        return { big: "Now", unit: "", line: "Shuttle arriving now", sub: "" };
      case "at_stop":
        return { big: "Here", unit: "", line: "The shuttle is at this stop", sub: "" };
      case "at_campus":
        return { big: "Here", unit: "", line: "The shuttle is at campus", sub: "" };
      case "after_departure": {
        const n = minutes(e.seconds);
        return { big: String(n), unit: "min", line: `About ${n} min after it leaves campus`, sub: "The shuttle is at campus now" };
      }
      case "after_campus": {
        const n = minutes(e.seconds);
        return { big: `${n}+`, unit: "min", line: `At least ${n} min`, sub: "It goes back to campus first" };
      }
      default:
        return {
          big: "—", unit: "", line: "Arrival estimate unavailable",
          sub: e.reason === "off_route" ? "The shuttle is away from its usual route" : "",
        };
    }
  }

  // Short label for the list of other stops.
  function shortLabel(e) {
    switch (e.kind) {
      case "eta": return `${minutes(e.seconds)} min`;
      case "arriving": return "Now";
      case "at_stop": case "at_campus": return "Here";
      case "after_departure": return `${minutes(e.seconds)} min after it leaves`;
      case "after_campus": return `${minutes(e.seconds)}+ min`;
      default: return "—";
    }
  }

  const api = {
    CAMPUS, distance, initialState, updateState, inService, hoursLabel,
    trackingStatus, rawEstimates, estimates, headline, shortLabel, statusText,
    minutes, miles, legSeconds, loopPosition, clockTime, ago,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Shuttle = api;
})(typeof window !== "undefined" ? window : globalThis);
