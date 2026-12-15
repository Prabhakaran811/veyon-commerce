import { database, disconnectDatabase } from "../src/config/database";
import { env } from "../src/config/env";
import { brandSlugFromName, nameKey } from "../src/modules/brands/schemas";

const names = [
  "Siemens", "Schneider Electric", "Mitsubishi Electric", "Omron", "Delta Electronics", "ABB", "Rockwell Automation",
  "Allen-Bradley", "Panasonic", "Fuji Electric", "Keyence", "SICK", "Pepperl+Fuchs", "Autonics", "IFM Electronic",
  "Phoenix Contact", "Weidmüller", "WAGO", "Moxa", "Festo", "SMC", "Honeywell", "Danfoss", "Yaskawa", "Mean Well",
  "Pro-face", "Beckhoff", "L&T", "Legrand", "Eaton",
];

async function seed() {
  if (env.NODE_ENV !== "development" || !database) throw new Error("Configure the development database and NODE_ENV=development");
  await database.brand.createMany({
    data: names.map((name, idx) => ({
      name, nameKey: nameKey(name), slug: brandSlugFromName(name), displayOrder: idx + 1, featured: idx < 4,
    })),
    skipDuplicates: true,
  });
  console.log("Development brands are available");
}
seed().catch(error => { console.error(error instanceof Error ? error.message : "Brand seed failed"); process.exitCode = 1; })
  .finally(disconnectDatabase);
