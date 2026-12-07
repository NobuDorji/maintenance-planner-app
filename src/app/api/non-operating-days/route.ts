import { addDays, getWeekStart } from "@/lib/date";
import { normalizeDateOnly } from "@/lib/operatingDays";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const requestedWeekStart = searchParams.get("weekStart");
  const parsedDate = requestedWeekStart ? new Date(requestedWeekStart) : null;
  const baseDate =
    parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
  const weekStart = getWeekStart(baseDate);
  const weekEnd = addDays(weekStart, 6);

  const [days, operatingDays] = await Promise.all([
    prisma.nonOperatingDay.findMany({
      where: { date: { gte: weekStart, lte: weekEnd } },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
    prisma.operatingDay.findMany({
      where: { date: { gte: weekStart, lte: weekEnd } },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
  ]);

  return Response.json({
    dates: days.map((d) => d.date),
    operatingDates: operatingDays.map((d) => d.date),
  });
}

export async function POST(request: Request) {
  const body = (await request.json()) as
    | { mode?: "copyForward"; weekStart?: string; weeks?: number }
    | { date?: string; active?: boolean };

  if ("mode" in body && body.mode === "copyForward") {
    const weeks = Number(body.weeks ?? 0);
    if (!body.weekStart || Number.isNaN(weeks) || weeks < 1) {
      return Response.json({ error: "入力内容が不正です。" }, { status: 400 });
    }
    const weekStart = getWeekStart(new Date(body.weekStart));
    if (Number.isNaN(weekStart.getTime())) {
      return Response.json({ error: "日付が不正です。" }, { status: 400 });
    }
    const weekEnd = addDays(weekStart, 6);
    const source = await prisma.nonOperatingDay.findMany({
      where: { date: { gte: weekStart, lte: weekEnd } },
      select: { date: true },
    });
    const rows: { date: Date }[] = [];
    for (let i = 1; i <= weeks; i += 1) {
      for (const day of source) {
        rows.push({ date: normalizeDateOnly(addDays(day.date, i * 7)) });
      }
    }
    if (rows.length > 0) {
      await prisma.$transaction(
        rows.map((row) =>
          prisma.nonOperatingDay.upsert({
            where: { date: row.date },
            update: {},
            create: row,
          }),
        ),
      );
    }
    return Response.json({ ok: true, copied: rows.length });
  }

  if (!("date" in body) || !body.date || typeof body.active !== "boolean") {
    return Response.json({ error: "入力内容が不正です。" }, { status: 400 });
  }
  const date = new Date(body.date);
  if (Number.isNaN(date.getTime())) {
    return Response.json({ error: "日付が不正です。" }, { status: 400 });
  }
  const normalized = normalizeDateOnly(date);
  const isSaturday = normalized.getDay() === 6;

  if (body.active) {
    await prisma.nonOperatingDay.upsert({
      where: { date: normalized },
      update: {},
      create: { date: normalized },
    });
    if (isSaturday) {
      await prisma.operatingDay.deleteMany({ where: { date: normalized } });
    }
  } else {
    await prisma.nonOperatingDay.deleteMany({
      where: { date: normalized },
    });
    if (isSaturday) {
      await prisma.operatingDay.upsert({
        where: { date: normalized },
        update: {},
        create: { date: normalized },
      });
    }
  }

  return Response.json({ ok: true });
}
