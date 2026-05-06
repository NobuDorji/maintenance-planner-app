const { PrismaBetterSqlite3 } = require("@prisma/adapter-better-sqlite3");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient({
  adapter: new PrismaBetterSqlite3({
    url: process.env.DATABASE_URL || "file:./dev.db",
  }),
});

const EQUIPMENT = [
  ["中塗りロボット", "中塗り工程", "ラップ交換", "週1", 7, "2026-04-27"],
  ["CB1ロボット", "CB1工程", "ラップ交換", "週1", 7, "2026-04-27"],
  ["CBINロボット", "CBIN工程", "ラップ交換", "週1", 7, "2026-04-27"],
  ["CB2ロボット", "CB2工程", "ラップ交換", "週1", 7, "2026-04-27"],
  ["CCINロボット", "CCIN工程", "ガン先タイツ交換", "週1", 7, "2026-04-27"],
  ["CCロボット", "CC工程", "ガン先タイツ交換", "週1", 7, "2026-04-27"],
  ["CBIN O/P", "CBIN工程", "ビニール養生交換", "月1", 30, "2026-04-01"],
  ["CCIN O/P", "CCIN工程", "ビニール養生交換", "月1", 30, "2026-04-01"],
];

const MEMBERS = ["田中", "佐藤", "鈴木", "高橋", "伊藤"];

async function main() {
  for (const name of MEMBERS) {
    const existing = await prisma.teamMember.findFirst({ where: { name } });
    if (!existing) {
      await prisma.teamMember.create({ data: { name } });
    }
  }

  for (const [name, location, taskType, cycleLabel, cycleDays, lastDoneAt] of EQUIPMENT) {
    const existing = await prisma.equipment.findFirst({ where: { name } });
    if (existing) {
      await prisma.equipment.update({
        where: { id: existing.id },
        data: { location, taskType, cycleLabel, cycleDays, isActive: true },
      });
      continue;
    }

    await prisma.equipment.create({
      data: {
        name,
        location,
        taskType,
        cycleLabel,
        cycleDays,
        lastDoneAt: new Date(lastDoneAt),
      },
    });
  }

  const [equipmentCount, memberCount] = await Promise.all([
    prisma.equipment.count(),
    prisma.teamMember.count(),
  ]);
  console.log({ equipmentCount, memberCount });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
