const trades = [
  ["Alta Electrical", "26-05", "Electrical rough-in", "5230"],
  ["Bayline Glass", "08-80", "Glazing", "5180"],
  ["Summit Steel", "05-12", "Structural steel", "5140"],
  ["Coastline Plumbing", "22-10", "Plumbing piping", "5220"],
  ["Harbor Drywall", "09-29", "Gypsum board", "5190"],
  ["Mesa Earthworks", "31-20", "Earth moving", "5310"],
  ["Oak & Iron Millwork", "06-40", "Architectural woodwork", "5160"],
  ["Westline Concrete", "03-30", "Cast-in-place concrete", "5130"],
];
const projects = [
  "Pier 17 Retrofit",
  "Hayes Valley Lofts",
  "Cedar Street School",
  "Mission Bay Clinic",
];
export function fixtures(run) {
  return Array.from({ length: 100 }, (_, idx) => {
    const n = idx + 1;
    const [vendor, code, description, gl] = trades[idx % 8];
    const invoice = "INV-" + (4020 + n);
    const project = projects[(idx + Math.floor(idx / 8)) % 4];
    const cents = n === 80 ? 250000 : 54000 + ((n * 73591) % 1390000);
    const payload = {
      run,
      source: "AP-" + (12000 + n),
      invoice,
      vendor,
      project,
      date: "2026-11-" + String(1 + Math.floor(idx / 4)).padStart(2, "0"),
      po: "PO-" + (7750 + n),
      code,
      gl,
      currency: "USD",
      cents,
    };
    return {
      ...payload,
      n,
      description,
      payload,
      status: "pending",
      erp: null,
    };
  });
}
