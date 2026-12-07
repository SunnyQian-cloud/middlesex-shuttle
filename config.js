// ─────────────────────────────────────────────────────────────────────────
//  Middlesex Shuttle settings
//  Everything in this file is public (anyone can see it in their browser).
//  After editing it, re-upload the site.
// ─────────────────────────────────────────────────────────────────────────

window.SHUTTLE_CONFIG = {
  // 1) Supabase connection (already filled in for the "middlesex-shuttle" project).
  //    This is the PUBLISHABLE key, which is safe to be public. NEVER put the secret /
  //    service_role key here. Leave both empty to run the page in demo mode.
  supabaseUrl: "https://mkrvgnwesbqlpzbtwylq.supabase.co",
  supabaseKey: "sb_publishable_50ceMOu3vkg5MjDEdWjEqA_ZxL_FleF",

  // 2) Service hours. Student-reported, still to be confirmed with Mr. Gilmore.
  timeZone: "America/New_York",
  serviceStart: "15:00",
  serviceEnd: "19:15",

  // 3) Stops, in the order the shuttle visits them. After the last stop it goes back
  //    to the first one. The first stop must be campus.
  //    landmark = how students would describe the spot.
  //    Coordinates are APPROXIMATE (from a map lookup). Replace them with the exact
  //    pickup spots: on a computer, right-click the spot in Google Maps and click the
  //    numbers at the top of the menu to copy them.
  //    radius = how close (in meters) the shuttle must be to count as "at" the stop.
  routeLabel: "Campus → Town → Campus",
  stops: [
    { name: "Campus", badge: "C", landmark: "Middlesex School",
      lat: 42.49987, lng: -71.36757, radius: 400 },
    { name: "Stop 1", badge: "1", landmark: "Parking lot across from Bank of America",
      lat: 42.46034, lng: -71.35191, radius: 60 },
    { name: "Stop 2", badge: "2", landmark: "Next to Dunkin' on Thoreau St",
      lat: 42.45652, lng: -71.35670, radius: 60 },
  ],
  stopsConfirmed: false, // set to true once the school confirms the stop locations

  // 4) Road distance of each leg, in meters: Campus→Stop 1, Stop 1→Stop 2, Stop 2→Campus.
  //    These came from a routing service. The real driver's route may differ.
  legMeters: [5490, 760, 6540],
  // Stop 1→Campus when the shuttle skips Stop 2. A placeholder (assumed to be about the same as
  // the drive out) until someone measures it on a real ride.
  directReturnMeters: 5490,

  // 5) Estimate assumptions. These are placeholders until someone times a real loop.
  avgSpeedMps: 9,   // average speed in meters per second (9 m/s ≈ 20 mph, including lights)
  dwellSeconds: 120, // how long the shuttle usually waits at Stop 1 and Stop 2 (2 min; observed 2–3).
                     // Kept on the short side so students aren't told it's later than it is.
                     // If it waits longer, later stops show "min after it leaves" instead.

  // 6) Timing
  sendEverySeconds: 5,          // how often the driver's phone sends its location
  checkEverySeconds: 5,         // how often students' phones check for it
  staleAfterSeconds: 30,        // older than this: "estimate may be off"
  unavailableAfterSeconds: 120, // older than this: "location unavailable"
  maxAccuracyMeters: 150,       // driver GPS readings less accurate than this are not sent
};
