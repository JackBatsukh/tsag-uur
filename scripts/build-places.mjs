// Builds public/data/places-mn.json — Mongolian place names for offline
// search and "nearest place" labels — from a GeoNames country dump.
//
// Source: GeoNames (https://www.geonames.org), CC BY 4.0.
//   https://download.geonames.org/export/dump/MN.zip               → MN.txt
//   https://download.geonames.org/export/dump/alternatenames/MN.zip → alt-MN.txt
//
// usage: node scripts/build-places.mjs <MN.txt> <alt-MN.txt>
// After regenerating, bump VERSION in public/sw.js: the file is cached cache-first.
//
// Output rows: [nameMn, aimagMn, kind, latitude, longitude]
//   kind 0 = capital, 1 = aimag centre, 2 = soum, 3 = Ulaanbaatar district.
import { readFileSync, writeFileSync } from "node:fs";

const [placesPath, alternatesPath] = process.argv.slice(2);
if (!placesPath || !alternatesPath) {
  console.error("usage: node scripts/build-places.mjs <MN.txt> <alt-MN.txt>");
  process.exit(1);
}

const CYRILLIC = /[А-Яа-яЁёӨөҮү]/;
const ULAANBAATAR_ADMIN1 = "20";

// Soums whose GeoNames record has no Cyrillic name. Spelled by hand.
const MANUAL_NAMES = new Map(Object.entries({
  "Bayangol": "Баянгол", "Bayantümen": "Баянтүмэн", "Erdenetsagaan": "Эрдэнэцагаан",
  "Darĭganga": "Дарьганга", "Ongon": "Онгон", "Naran": "Наран", "Sühbaatar": "Сүхбаатар",
  "Darhan": "Дархан", "Dzamyn Üüd": "Замын-Үүд", "Sümber": "Сүмбэр", "Bayantal": "Баянтал",
  "Shiveegovĭ": "Шивээговь", "Bayan-Ovoo": "Баян-Овоо", "Öldziyt": "Өлзийт", "Ugtaal": "Угтаал",
  "Bayan": "Баян", "Baganuur": "Багануур", "Bayandzürh": "Баянзүрх", "Mandal": "Мандал",
  "Jargalant": "Жаргалант", "Orhon": "Орхон", "Dashinchilen": "Дашинчилэн",
  "Bayannuur": "Баяннуур", "Gurvanbulag": "Гурванбулаг", "Rashaant": "Рашаант",
  "Bulgan District": "Булган", "Erdenebulgan": "Эрдэнэбулган", "Bulgan": "Булган",
  "Bogd": "Богд", "Yösöndzüyl": "Есөнзүйл", "Bayanbulag": "Баянбулаг",
  "Bayanhongor": "Баянхонгор", "Khovd": "Ховд", "Ölgii": "Өлгий", "Dzüüngovĭ": "Зүүнговь",
  "Dörvöljin": "Дөрвөлжин", "Khairkhan": "Хайрхан", "Olziit": "Өлзийт",
  "Mönkhkhairkhan": "Мөнххайрхан", "Öndörkhangai": "Өндөрхангай", "Züüngovi": "Зүүнговь",
  "Züünkhangai": "Зүүнхангай", "Yesönbulag": "Есөнбулаг", "Bayanzürkh": "Баянзүрх",
  "Khatgal": "Хатгал", "Kherlen": "Хэрлэн", "Khölönbuir": "Хөлөнбуйр",
  "Baruun Bayan-Ulaan": "Баруунбаян-Улаан", "Bat-Ölzii": "Бат-Өлзий", "Yesönzüil": "Есөнзүйл",
  "Züünbayan-Ulaan": "Зүүнбаян-Улаан", "Khüder": "Хүдэр", "Züünbüren": "Зүүнбүрэн",
  "Khan-Uul": "Хан-Уул", "Sainshand": "Сайншанд", "Ulaanbaatar Hot": "Улаанбаатар",
}));

// GeoNames has no usable records for most Ulaanbaatar districts. Approximate
// district centres (±2 km), enough for "nearest place" labels and search.
const ULAANBAATAR_DISTRICTS = [
  ["Баянгол", 47.912, 106.86], ["Баянзүрх", 47.92, 106.98], ["Сонгинохайрхан", 47.93, 106.78],
  ["Сүхбаатар", 47.93, 106.92], ["Хан-Уул", 47.87, 106.88], ["Чингэлтэй", 47.95, 106.91],
  ["Налайх", 47.77, 107.26], ["Багануур", 47.785, 108.36], ["Багахангай", 47.33, 107.47],
];
// A soum's GeoNames point is often its area's centroid; its centre settlement
// (PPLA2) is what people mean, so use one if it lies this close.
const SOUM_CENTRE_MAX_KM = 25;

/** Cyrillic Mongolian names per GeoNames id; the shortest form wins ("Тариат" over "Тариат Сум"). */
const cyrillicNames = new Map();
for (const line of readFileSync(alternatesPath, "utf8").split("\n")) {
  const field = line.split("\t");
  if (field[2] !== "mn" || !CYRILLIC.test(field[3] ?? "")) continue;
  const id = field[1];
  const name = field[3].replace(/\s+(Аймаг|аймаг|Сум|сум|Дүүрэг|дүүрэг)$/u, "").trim();
  const current = cyrillicNames.get(id);
  if (!current || name.length < current.length) cyrillicNames.set(id, name);
}

const rows = readFileSync(placesPath, "utf8").split("\n").filter(Boolean).map((line) => {
  const field = line.split("\t");
  return {
    id: field[0], name: field[1], latitude: Number(field[4]), longitude: Number(field[5]),
    code: field[7], admin1: field[10],
  };
});

const nameOf = (row) => cyrillicNames.get(row.id) ?? MANUAL_NAMES.get(row.name);

const aimagNames = new Map();
for (const row of rows.filter((candidate) => candidate.code === "ADM1")) {
  const name = nameOf(row);
  if (name) aimagNames.set(row.admin1, name);
}

const round = (value) => Math.round(value * 1e4) / 1e4;
const places = [];
const seen = new Set();
const add = (name, row, kind) => {
  const aimag = aimagNames.get(row.admin1) ?? "";
  const key = `${name}|${aimag}`;
  // One entry per name within an aimag; the first (most important kind) wins.
  if (seen.has(key)) return;
  seen.add(key);
  places.push([name, aimag, kind, round(row.latitude), round(row.longitude)]);
};

const distanceKm = (left, right) => {
  const x = (right.longitude - left.longitude) * 111.32 * Math.cos(((left.latitude + right.latitude) / 2) * Math.PI / 180);
  const y = (right.latitude - left.latitude) * 111.32;
  return Math.hypot(x, y);
};
const soumCentres = rows.filter((candidate) => candidate.code === "PPLA2");
const usedCentres = new Set();
/** The unused soum-centre settlement nearest to an ADM2 point in the same aimag. */
const centreFor = (soum) => {
  let best = null;
  let bestKm = SOUM_CENTRE_MAX_KM;
  for (const centre of soumCentres) {
    if (centre.admin1 !== soum.admin1 || usedCentres.has(centre.id)) continue;
    const km = distanceKm(soum, centre);
    if (km < bestKm) { best = centre; bestKm = km; }
  }
  if (best) usedCentres.add(best.id);
  return best;
};

for (const row of rows.filter((candidate) => candidate.code === "PPLC")) add(nameOf(row) ?? row.name, row, 0);
for (const row of rows.filter((candidate) => candidate.code === "PPLA")) add(nameOf(row) ?? row.name, row, 1);
for (const [name, latitude, longitude] of ULAANBAATAR_DISTRICTS) {
  add(name, { latitude, longitude, admin1: ULAANBAATAR_ADMIN1 }, 3);
}
const missing = [];
let moved = 0;
for (const row of rows.filter((candidate) => candidate.code === "ADM2" && candidate.admin1 !== ULAANBAATAR_ADMIN1)) {
  const name = nameOf(row);
  if (!name) { missing.push(row.name); continue; }
  const centre = centreFor(row);
  if (centre) moved += 1;
  add(name, centre ? { ...row, latitude: centre.latitude, longitude: centre.longitude } : row, 2);
}
console.log(`${moved} soums placed at their centre settlement`);

places.sort((left, right) => left[2] - right[2] || left[0].localeCompare(right[0], "mn"));
const output = {
  attribution: "GeoNames, CC BY 4.0",
  fields: ["nameMn", "aimagMn", "kind", "latitude", "longitude"],
  places,
};
writeFileSync(new URL("../public/data/places-mn.json", import.meta.url), JSON.stringify(output));
console.log(`${places.length} places written`);
if (missing.length) console.log(`no Cyrillic name (skipped): ${missing.join(", ")}`);
