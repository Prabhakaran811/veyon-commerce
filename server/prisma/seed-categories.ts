import { database, disconnectDatabase } from "../src/config/database";
import { env } from "../src/config/env";

const categories = [
  ["industrial-automation-products", "Industrial Automation Products"],
  ["electrical-panel-components", "Electrical Panel Components"],
  ["industrial-sensors-and-instrumentation", "Industrial Sensors and Instrumentation"],
  ["industrial-communication-and-iiot", "Industrial Communication and IIoT"],
  ["electrical-and-wiring-accessories", "Electrical and Wiring Accessories"],
] as const;
const subcategories = [
  ["plc-and-expansion-modules", "PLC and Expansion Modules"],
  ["hmi-and-industrial-displays", "HMI and Industrial Displays"],
  ["scada-software-and-licenses", "SCADA Software and Licenses"],
  ["variable-frequency-drives", "Variable Frequency Drives (VFD)"],
  ["servo-motors-and-drives", "Servo Motors and Drives"],
  ["stepper-motors-and-drives", "Stepper Motors and Drives"],
  ["industrial-controllers", "Industrial Controllers"],
  ["remote-io-modules", "Remote I/O Modules"],
] as const;

async function seed() {
  if (env.NODE_ENV !== "development" || !database) {
    throw new Error("Category seed requires a configured development database and NODE_ENV=development");
  }
  await database.$transaction(async tx => {
    const roots = [];
    for (const [index, [slug, name]] of categories.entries()) {
      roots.push(await tx.category.upsert({ where: { slug }, create: { slug, name, displayOrder: index + 1 }, update: {} }));
    }
    const categoryId = roots[0].id;
    for (const [index, [slug, name]] of subcategories.entries()) {
      await tx.subcategory.upsert({
        where: { categoryId_slug: { categoryId, slug } }, update: {},
        create: { categoryId, slug, name, displayOrder: index + 1 },
      });
    }
  });
  console.log("Development categories are available");
}

seed().catch(error => { console.error(error instanceof Error ? error.message : "Seed failed"); process.exitCode = 1; })
  .finally(disconnectDatabase);
