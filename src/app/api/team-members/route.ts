import { prisma } from "@/lib/prisma";

export async function GET() {
  const members = await prisma.teamMember.findMany({
    orderBy: { id: "asc" },
  });
  return Response.json({ members });
}

export async function POST(request: Request) {
  const body = (await request.json()) as { name?: string };
  const name = body.name?.trim();

  if (!name) {
    return Response.json({ error: "班員名は必須です。" }, { status: 400 });
  }

  try {
    const member = await prisma.teamMember.create({
      data: { name },
    });
    return Response.json({ member });
  } catch {
    return Response.json(
      { error: "同じ名前の班員がすでに登録されています。" },
      { status: 409 },
    );
  }
}
