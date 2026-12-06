// @ts-check
// F16: en texts owned by the F16 implementer (kept apart so parallel agents never edit the same file). Merged in i18n.js.
// FEAT-16b (corner plot, c.*) and FEAT-17 (zone picker, z.*).
export default /** @type {Record<string, string>} */ ({
  "c.title": "Corner plot?",
  "c.t": "If your plot touches two roads, add the second road side. DINA then counts both sides as road sides.",
  "c.add": "Add a second road side",
  "c.remove": "Remove the second road",
  "c.pick": "Which side is the second road?",
  "c.w": "Width of the second road",
  "c.road2": "Road 2",
  "c.note": "This is a corner plot. Both road sides are used for the setbacks and the road limits.",
  "z.pick": "Which zone should DINA use?",
  "z.auto": "Auto (from the city map)",
  "z.opt.8": "ย.8 — high-density homes (you can build up to 6× the plot area)",
  "z.opt.9": "ย.9 — high-density homes (you can build up to 7× the plot area)",
  "z.opt.10": "ย.10 — high-density homes (you can build up to 8× the plot area)",
  "z.d.8": "High-density residential (brown)",
  "z.d.9": "High-density residential (brown)",
  "z.d.10": "High-density residential (brown)",
  "z.far": "You can build up to {far}× the plot area (FAR). Keep open space of at least {osr}% of the floor area (OSR).",
  "z.other": "This place is in zone {z}. DINA supports only ย.8, ย.9 and ย.10. It uses ย.10 values as an example, so treat the results with care.",
});
